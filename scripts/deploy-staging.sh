#!/usr/bin/env bash
set -euo pipefail
# Invoked by the GitHub staging job after OIDC authentication.
required=(AWS_REGION ECR_REPOSITORY CFN_STACK ECS_CLUSTER TASK_EXECUTION_ROLE
  DATABASE_SECRET DATABASE_CA_SECRET PRIVATE_SUBNETS TASK_SECURITY_GROUP TARGET_GROUP
  STAGING_URL EXPECTED_IMAGE_ID GITHUB_SHA GITHUB_RUN_ID GITHUB_RUN_ATTEMPT RUNNER_TEMP)
for name in "${required[@]}"; do
  if [[ -z "${!name:-}" ]]; then
    echo "::error::Set the staging variable $name"
    exit 1
  fi
done
[[ $STAGING_URL == https://* ]] || { echo "::error::STAGING_URL must use HTTPS"; exit 1; }

source_tag="forma-ci:$GITHUB_SHA"
docker load --input "$RUNNER_TEMP/forma-image.tar.gz"
image_id=$(docker image inspect "$source_tag" --format '{{.Id}}')
if [[ $image_id != "$EXPECTED_IMAGE_ID" ]]; then
  echo "::error::Downloaded image differs from the image that passed the Compose smoke test"
  exit 1
fi

repo=$(aws ecr describe-repositories --repository-names "$ECR_REPOSITORY" --query 'repositories[0].repositoryUri' --output text)
registry=${repo%%/*}
aws ecr get-login-password | docker login --username AWS --password-stdin "$registry"
trap 'docker logout "$registry" >/dev/null || true' EXIT

tag="$GITHUB_SHA-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT"
docker tag "$source_tag" "$repo:$tag"
docker push "$repo:$tag"
digest=$(aws ecr describe-images --repository-name "$ECR_REPOSITORY" --image-ids "imageTag=$tag" --query 'imageDetails[0].imageDigest' --output text)
[[ $digest =~ ^sha256:[0-9a-f]{64}$ ]] || { echo "::error::ECR did not return an image digest"; exit 1; }
uploaded_id=$(aws ecr batch-get-image --repository-name "$ECR_REPOSITORY" --image-ids "imageDigest=$digest" --query 'images[0].imageManifest' --output text | jq -er '.config.digest')
if [[ $uploaded_id != "$EXPECTED_IMAGE_ID" ]]; then
  echo "::error::Published image differs from the tested image"
  exit 1
fi
cloudformation_args=()
if [[ -n "${CFN_ROLE_ARN:-}" ]]; then cloudformation_args+=(--role-arn "$CFN_ROLE_ARN"); fi
aws cloudformation deploy --stack-name "$CFN_STACK" --template-file infra/fargate.yaml \
  --no-fail-on-empty-changeset "${cloudformation_args[@]}" --parameter-overrides \
  "Image=$repo@$digest" "Cluster=$ECS_CLUSTER" "ExecutionRole=$TASK_EXECUTION_ROLE" \
  "DatabaseSecret=$DATABASE_SECRET" "DatabaseCASecret=$DATABASE_CA_SECRET" \
  "PrivateSubnets=$PRIVATE_SUBNETS" "SecurityGroup=$TASK_SECURITY_GROUP" "TargetGroup=$TARGET_GROUP"

outputs=$(aws cloudformation describe-stacks --stack-name "$CFN_STACK" --query 'Stacks[0].Outputs' --output json)
service=$(jq -er '.[] | select(.OutputKey=="ServiceName") | .OutputValue' <<<"$outputs")
task=$(jq -er '.[] | select(.OutputKey=="TaskDefinitionArn") | .OutputValue' <<<"$outputs")
aws ecs wait services-stable --cluster "$ECS_CLUSTER" --services "$service"
aws ecs describe-services --cluster "$ECS_CLUSTER" --services "$service" --output json |
  jq -e --arg task "$task" '.services[0] | .desiredCount > 0 and .runningCount == .desiredCount and
    any(.deployments[]; .status == "PRIMARY" and .taskDefinition == $task and .rolloutState == "COMPLETED")' >/dev/null
EXPECTED_RELEASE_DIGEST="$digest" node scripts/smoke.mjs "$STAGING_URL"
printf 'Staging verified for commit `%s` and image `%s@%s`.\n' "$GITHUB_SHA" "$repo" "$digest" >> "$GITHUB_STEP_SUMMARY"
