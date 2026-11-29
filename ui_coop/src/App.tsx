import type { JSX } from "@solidjs/web";
import { createRouter } from "@solidjs/router";
import { fileRoutes } from "@solidjs/router/fs";
import { pageRoutes } from "virtual:file-routes";
import { Title } from "@solidjs/meta";
import { AuthProvider } from "~/lib/auth-context";
import NavBar from "~/components/layout/NavBar";
import AiChatDrawer from "~/components/ai/AiChatDrawer";
import "./app.css";

const Router = createRouter({ routes: fileRoutes(pageRoutes) });

function AppShell(props: { children?: JSX.Element }) {
  return (
    <AuthProvider>
      <Title>The Coop | Short-Term Rentals</Title>
      <div class="min-h-screen flex flex-col bg-base-100 text-base-content">
        <NavBar />
        <div class="flex-1">{props.children}</div>
        <AiChatDrawer />
      </div>
    </AuthProvider>
  );
}

export default function App() {
  return (
    <Router>
      {(props) => <AppShell>{props.children}</AppShell>}
    </Router>
  );
}