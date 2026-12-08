import "@fontsource-variable/inter";
import "./style.css";
export const metadata = {
  title: "Forma · Sales & billing",
  description: "Client relationships, deals and invoicing",
};
export default function Layout({ children }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
