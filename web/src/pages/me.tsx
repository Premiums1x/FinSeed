import { ArrowRight, RotateCw } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router";
import { StatePage } from "@/components/brand";
import { ReportRoundCard } from "@/components/report-round-card";
import { Page } from "@/components/shell";
import { Button } from "@/components/ui/button";
import { reportClient, ReportError } from "@/lib/report-client";
import { REPORT_SOURCE } from "@/lib/report-format";
import type { Profile, SessionCard } from "@/lib/report-types";
import { parts } from "@/lib/utils";

export default function Me() {
  const [profile, setProfile] = useState<Profile | null>(null);
  const [sessions, setSessions] = useState<SessionCard[]>([]);
  const [phase, setPhase] = useState<"loading" | "ready" | "error" | "local">("loading");
  const [error, setError] = useState<string | null>(null);

  const load = () => {
    if (REPORT_SOURCE !== "server") {
      setPhase("local");
      return;
    }
    setPhase("loading");
    Promise.all([reportClient.getProfile(), reportClient.listSessions()]).then(
      ([next, list]) => {
        setProfile(next);
        setSessions(list.items);
        setPhase("ready");
        setError(null);
      },
      (e) => {
        setPhase("error");
        setError(e instanceof ReportError ? e.message : "个人中心没有正常响应");
      },
    );
  };

  useEffect(() => {
    load();
  }, []);

  return (
    <Page title="我的">
      {phase === "loading" ? (
        <StatePage title="正在打开个人中心…" busy />
      ) : phase === "local" ? (
        <StatePage title="个人中心需要联调后端" actions={<Button asChild variant="sun" size="lg"><Link to="/reviews" viewTransition>查看本局复盘<ArrowRight /></Link></Button>}>
          仅前端模式没有跨局档案。接上 FastAPI 后，这里会显示演示身份和练习进度。
        </StatePage>
      ) : phase === "error" ? (
        <StatePage title="暂时读不到个人中心" actions={<Button variant="sun" size="lg" onClick={load}><RotateCw />重新读取</Button>}>
          {error}
        </StatePage>
      ) : profile ? (
        <div className="mx-auto w-full max-w-[1440px] px-5 pb-16 pt-6 lg:px-10 lg:pt-10">
          <h1 className="display text-[clamp(36px,4.8vw,68px)]">我的练习</h1>
          <p className="mt-2 max-w-[42em] text-ink-2">当前是本机演示身份，不需要注册。投资资产仍留在各自模式里，这里只汇总练习进度。</p>
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            <div className="rounded-[28px] bg-paper p-6">
              <p className="text-sm text-ink-2">演示身份</p>
              <p className="mt-2 text-2xl font-extrabold">{profile.id}</p>
            </div>
            <div className="rounded-[28px] bg-paper p-6">
              <p className="text-sm text-ink-2">练习局</p>
              <p className="figure mt-2 text-4xl">{profile.sessionCount}</p>
            </div>
            <div className="rounded-[28px] bg-paper p-6">
              <p className="text-sm text-ink-2">复盘报告</p>
              <p className="figure mt-2 text-4xl">{profile.reportCount}</p>
            </div>
          </div>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild variant="sun" size="lg">
              <Link to="/reviews?scope=all" viewTransition>
                查看全部复盘
                <ArrowRight />
              </Link>
            </Button>
            <Button asChild variant="soft" size="lg">
              <Link to="/replay" viewTransition>继续练习</Link>
            </Button>
          </div>
          {profile.latestReport && (
            <section className="mt-10">
              <h2 className="mb-4 text-xl font-extrabold">最近一份报告</h2>
              <ReportRoundCard summary={profile.latestReport} round={null} sessionId={profile.latestReport.sessionId} />
            </section>
          )}
          <section className="mt-10">
            <h2 className="mb-4 text-xl font-extrabold">最近的练习局</h2>
            {!sessions.length ? (
              <p className="text-ink-2">还没有开过局。</p>
            ) : (
              <ul className="grid gap-3">
                {sessions.map((item) => (
                  <li key={item.id}>
                    <Link to={"/replay/" + item.id} viewTransition className="flex flex-wrap items-center justify-between gap-3 rounded-[24px] bg-paper px-5 py-4">
                      <span>
                        <b>{parts(item.startAt).short} {parts(item.startAt).time} 开局</b>
                        <span className="mt-1 block text-sm text-ink-2">截至 {parts(item.currentAt).short} {parts(item.currentAt).time} · {item.reportCount} 份报告</span>
                      </span>
                      <span className="text-sm font-bold text-what">{item.status === "FINISHED" ? "已结束" : "可继续"}</span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : null}
    </Page>
  );
}
