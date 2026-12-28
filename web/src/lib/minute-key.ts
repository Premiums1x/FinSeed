/** 图表与成交统一使用北京时间分钟键，例如 2026-07-22 11:05。 */
const ISO_MINUTE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:00\+08:00$/;

/** 接口返回的 ISO 分钟时间转成分钟键，其余值原样返回。 */
export const minuteKey = (value: unknown) =>
  typeof value === "string" && ISO_MINUTE.test(value) ? value.slice(0, 16).replace("T", " ") : value;

/** JSON.parse 的 reviver：只转换指定字段，不改动其他内容。 */
export const minuteKeyReviver =
  (...keys: string[]) =>
  (key: string, value: unknown) =>
    keys.includes(key) ? minuteKey(value) : value;
