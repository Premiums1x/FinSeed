import { useEffect, useState } from "react";

const query = "(max-width: 1023px)";
export function useCompact() {
  const [v, set] = useState(() => matchMedia(query).matches);
  useEffect(() => {
    const m = matchMedia(query);
    const on = () => set(m.matches);
    m.addEventListener("change", on);
    return () => m.removeEventListener("change", on);
  }, []);
  return v;
}
