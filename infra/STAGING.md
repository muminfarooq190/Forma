# Deploy Forma to AWS staging

In GitHub Actions, choose **Verify Forma → Run workflow**, select **main**, then enable **Deploy the verified image to the configured AWS staging stack**. The run tests, packages and deploys that commit. A normal push or pull request runs the verification job. The staging action can create billable resources.

## Configure the target

The application stack provisions one Fargate task with web and API containers, an ECS service and a CloudWatch log group. Supply an existing ECS cluster, ECR repository, database, network and HTTPS listener. The ALB must already forward the staging hostname to an IP target group on port 3000 with the health check path `/api/health`. The GitHub runner needs HTTPS access to that hostname. Private tasks need routes or VPC endpoints for ECR, Secrets Manager and CloudWatch Logs.

Create a GitHub environment named `staging`, restrict deployments to `main`, and configure these environment variables.

| Variable | Value |
| --- | --- |
| AWS_REGION | AWS Region containing the stack and ECR repository |
| AWS_DEPLOY_ROLE_ARN | IAM role that GitHub Actions assumes through OIDC |
| ECR_REPOSITORY | Existing private ECR repository name, for example `forma-staging` |
| CFN_STACK | Staging application stack name, for example `forma-staging` |
| CFN_ROLE_ARN | Optional CloudFormation service role ARN |
| ECS_CLUSTER | Existing cluster name or ARN |
| TASK_EXECUTION_ROLE | ECS task **execution** role ARN for image pulls, log delivery and secret retrieval |
| DATABASE_SECRET | Secrets Manager ARN of a plaintext PostgreSQL URL containing credentials and the RDS endpoint hostname |
| DATABASE_CA_SECRET | Secrets Manager ARN of the raw PEM bundle for the database's certificate authority |
| PRIVATE_SUBNETS | Comma-separated private subnet IDs in the target group's VPC |
| TASK_SECURITY_GROUP | Task security group ID allowing port 3000 from the ALB and database egress |
| TARGET_GROUP | ARN of the target group attached to the HTTPS listener |
| STAGING_URL | Public HTTPS origin for the staging site, for example `https://forma-staging.example.com` |

Configure the database security group to accept connections from the task security group. Store database credentials in Secrets Manager. Put the endpoint hostname in the URL and omit SSL query options. The Fargate task passes the CA bundle to the PostgreSQL client and requires certificate and hostname verification. AWS publishes a PEM bundle for each RDS Region. [RDS certificate bundles](https://docs.aws.amazon.com/AmazonRDS/latest/UserGuide/UsingWithRDS.SSL.html)

Configure the deployment role's trust policy for GitHub's OIDC provider, the `sts.amazonaws.com` audience and the exact subject for this repository's `staging` environment. Repositories using immutable subjects include the owner and repository IDs in the subject. The GitHub environment's branch rule enforces the allowed branch at the provider. [GitHub OIDC configuration for AWS](https://docs.github.com/en/actions/how-tos/secure-your-work/security-harden-deployments/oidc-in-aws)

Scope the deployment role to the staging ECR repository, CloudFormation stack and ECS service. It needs ECR authorization, image push and image/manifest reads, CloudFormation change-set creation, execution and description, stack and ECS service reads. Give the CloudFormation service role permissions to create and update the ECS service, task definition and log group and to pass the named ECS execution role. With a separate CloudFormation service role, the deployment role also needs permission to pass it. Without one, the deployment role performs the resource operations. Grant the ECS execution role access to the two named secrets and any customer-managed KMS key used to encrypt them.

## Verify and recover

The verification job builds one linux/amd64 image and starts it with PostgreSQL in Docker Compose. The smoke check signs up a temporary workspace and exercises billing through the web endpoint. The deployment job loads that image, checks its image ID, pushes a unique ECR tag and checks the ECR manifest's configuration digest. CloudFormation receives the digest-qualified image URI.

A successful deployment requires a completed primary ECS deployment on the expected task definition. The public smoke check loads the home page, checks the database-backed health response for the expected release digest, and checks that a signed-out workspace request returns HTTP 401. These public probes only read data. The Actions summary records the commit and deployed image URI.

ECS uses its rolling-deployment circuit breaker. A failed rollout can return to a previously completed deployment. If the public check fails after CloudFormation completes, the workflow reports failure. Inspect the ECS service events, ALB target health, CloudWatch logs and `/api/health` before retrying. To restore a compatible prior application image, update the same stack's `Image` parameter to the previous verified ECR digest and retain the other parameter values. Keep prior release images in ECR for the rollback window. [ECS deployment circuit breaker](https://docs.aws.amazon.com/AmazonECS/latest/developerguide/deployment-circuit-breaker.html)

## Database upgrades

Version 0.5 records the four existing SQL migrations in `forma_migrations` in one transaction. PostgreSQL serializes competing startup migrations with an advisory lock. Previously recorded scripts are checked by SHA-256 and skipped on restart. Add future changes as new ordered files in `api/migrations.ts`. Preserve applied scripts. Existing 0.1–0.4 databases use the original idempotent scripts for their first recorded upgrade. Back up staging before first adoption and verify an existing owner's access and invoice balance. Application rollback requires a compatible schema. Restore a tested database backup for incompatible schema changes.
