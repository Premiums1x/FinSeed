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
  // 直接写条件而不引用常量，正式接口未接入时整块代码不会进入生产包
  ...(import.meta.env.DEV || import.meta.env.VITE_INVEST_API ? [
    { path: "/invest", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/invest-home")).default }) },
    { path: "/invest/quotes/:symbol", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/invest-quote")).default }) },
    { path: "/invest/portfolio", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/invest-portfolio")).default }) },
  ] : []),
  { path: "/reviews", Component: Reviews },
  { path: "/reviews/:sessionId/:sellFillId", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/review-detail")).default }) },
  { path: "/me", HydrateFallback: Fallback, lazy: async () => ({ Component: (await import("./pages/me")).default }) },
  { path: "*", Component: NotFound },
]);

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <RouterProvider router={router} />
  </StrictMode>,
);
