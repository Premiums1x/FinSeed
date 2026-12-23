import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createBrowserRouter, Link, RouterProvider } from "react-router";
import { StatePage } from "./components/brand";
import { Page } from "./components/shell";
import { Button } from "./components/ui/button";
import "./index.css";
import Home from "./pages/home";
import Reviews from "./pages/reviews";
import Start from "./pages/start";

const Fallback = () => <StatePage title="正在打开…" busy />;
const NotFound = () => (
  <Page title="没有这一页">
    <StatePage title="没有这个页面" actions={<Button asChild variant="sun"><Link to="/">回到首页</Link></Button>}>请检查链接是否正确。</StatePage>
  </Page>
);

// 图表体积较大，只在交易台与复盘详情加载
const router = createBrowserRouter([
  { path: "/", Component: Home, ErrorBoundary: NotFound },
  { path: "/replay", Component: Start },
  { path: "/replay/:sessionId", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/desk")).default }) },
  { path: "/reviews", Component: Reviews },
  { path: "/reviews/:sessionId/:sellFillId", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/review-detail")).default }) },
  { path: "*", Component: NotFound },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
