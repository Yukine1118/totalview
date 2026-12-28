import { describe, expect, it } from "vitest";
import { fractionToUsedPct, parseAgyUsage } from "../../scripts/aiwr-upload/lib/agyUsage";
import { usageItemsFromFile } from "../../scripts/aiwr-upload/lib/usageFile";

/** 結構照 agy usage --json。數字是 DEMO,不是真實額度。 */
function agyDemo() {
  return {
    status: "SUCCESS",
    command: {
      name: "usage",
      data: {
        groups: [
          {
            name: "Gemini Models",
            buckets: [
              { id: "gemini-weekly", window: "weekly", remaining_fraction: 0.8, reset_time: "2026-12-08T13:39:46Z" },
              { id: "gemini-5h", window: "5h", remaining_fraction: 1, reset_time: "2026-12-03T15:19:40Z" },
            ],
          },
          {
            name: "Claude and GPT models",
            buckets: [
              { id: "3p-weekly", window: "weekly", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
              { id: "3p-5h", window: "5h", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
            ],
          },
        ],
      },
    },
  };
}

const now = new Date("2026-12-03T07:00:00Z");

describe("agy usage --json → Antigravity", () => {
  it("週額度是主數字,5 小時桶分開,epoch 不寫成重置時間,3p 沒用量就不提", () => {
    const parsed = parseAgyUsage(agyDemo(), now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.item).toEqual({
      service: "Antigravity",
      used_pct: 20,
      reset_at: "2026-12-08T13:39:46Z",
      used_pct_5h: 0,
      reset_at_5h: "2026-12-03T15:19:40Z",
      source: "auto",
      as_of: "2026-12-03T15:00:00+08:00",
    });
    expect(parsed.item).not.toHaveProperty("note");
    expect(JSON.stringify(parsed.item)).not.toContain("1970");
  });

  it("週桶或 5 小時桶的 1970 重置時間省略,已用百分比仍在", () => {
    const raw = agyDemo();
    raw.command.data.groups[0].buckets[0].reset_time = "1970-01-01T00:00:00Z";
    raw.command.data.groups[0].buckets[1].reset_time = "1970-01-01T08:00:00+08:00";
    raw.command.data.groups[0].buckets[1].remaining_fraction = 0.25;
    const parsed = parseAgyUsage(raw, now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.item.used_pct).toBe(20);
    expect(parsed.item.used_pct_5h).toBe(75);
    expect(parsed.item).not.toHaveProperty("reset_at");
    expect(parsed.item).not.toHaveProperty("reset_at_5h");
  });

  it("完全沒用過的桶沒有 reset_time 也可以;用過卻沒有就失敗", () => {
    type Bucket = { remaining_fraction: number; reset_time?: string | null };
    const raw = agyDemo();
    const [gemini, third] = raw.command.data.groups.map((g) => g.buckets as Bucket[]);
    delete third[0].reset_time;
    delete third[1].reset_time;
    gemini[1].reset_time = null;
    const parsed = parseAgyUsage(raw, now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.item).toMatchObject({ used_pct: 20, reset_at: "2026-12-08T13:39:46Z", used_pct_5h: 0 });
    expect(parsed.item).not.toHaveProperty("reset_at_5h");
    expect(parsed.item).not.toHaveProperty("note");

    third[0].remaining_fraction = 0.99;
    expect(parseAgyUsage(raw, now)).toEqual({ ok: false, error: "3p-weekly 的 reset_time 不是文字" });
  });

  it("3p 真的有用到才寫進 note,仍然只有一筆 Antigravity", () => {
    const raw = agyDemo();
    raw.command.data.groups[1].buckets[0].remaining_fraction = 0.5;
    raw.command.data.groups[1].buckets[1].remaining_fraction = 0.9;
    const parsed = parseAgyUsage(raw, now);
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.item.service).toBe("Antigravity");
    expect(parsed.item.note).toBe("Claude and GPT models 週已用 50%、5 小時已用 10%(沒有獨立卡片)");
    expect(parsed.item.used_pct).toBe(20);
  });

  it("已用百分比會夾住再四捨五入", () => {
    expect(fractionToUsedPct(0.8)).toBe(20);
    expect(fractionToUsedPct(1)).toBe(0);
    expect(fractionToUsedPct(0)).toBe(100);
    expect(fractionToUsedPct(1.4)).toBe(0);
    expect(fractionToUsedPct(-0.2)).toBe(100);
    expect(fractionToUsedPct(0.333)).toBe(67);
  });

  it("缺欄位或結構變了就失敗,不產生半份數字", () => {
    const cases: unknown[] = [
      null,
      { status: "FAILED" },
      { status: "SUCCESS", command: { name: "other", data: {} } },
      { status: "SUCCESS", command: { name: "usage" } },
      { ...agyDemo(), status: "SUCCESS", command: { name: "usage", data: { groups: [] } } },
    ];
    const renamed = agyDemo();
    renamed.command.data.groups[0].buckets[0].id = "weekly-renamed";
    cases.push(renamed);
    const missingFraction = agyDemo();
    delete (missingFraction.command.data.groups[0].buckets[0] as { remaining_fraction?: number }).remaining_fraction;
    cases.push(missingFraction);
    const extraGroup = agyDemo();
    extraGroup.command.data.groups.push({ name: "Something else", buckets: [] });
    cases.push(extraGroup);
    const stringFraction = agyDemo();
    (stringFraction.command.data.groups[0].buckets[0] as { remaining_fraction: unknown }).remaining_fraction = "0.8";
    cases.push(stringFraction);

    for (const input of cases) {
      const parsed = parseAgyUsage(input, now);
      expect(parsed.ok).toBe(false);
      if (!parsed.ok) expect(parsed.error.length).toBeGreaterThan(0);
    }
  });
});

describe("用量檔", () => {
  it("ai_usage 陣列、單筆、agy 原始輸出都可以;壞掉的整份不要", () => {
    const items = usageItemsFromFile(
      JSON.stringify({
        ai_usage: [
          {
            service: "Grok Premium",
            used_pct: 12,
            source: "auto",
            note: "DEMO:只含 Grok Bot,不含完整 Premium",
            as_of: "2026-12-03T18:00:00+08:00",
          },
        ],
      }),
      now,
    );
    expect(items.ok).toBe(true);
    if (items.ok) expect(items.items[0]).toMatchObject({ service: "Grok Premium", source: "auto", used_pct: 12 });

    const one = usageItemsFromFile(
      JSON.stringify({ service: "Claude Pro", used_pct: 40, as_of: "2026-12-03T18:00:00+08:00" }),
      now,
    );
    expect(one.ok).toBe(true);
    if (one.ok) expect(one.items[0].source).toBe("manual");

    const agy = usageItemsFromFile(JSON.stringify(agyDemo()), now);
    expect(agy.ok).toBe(true);
    if (agy.ok) expect(agy.items).toHaveLength(1);

    const bad = usageItemsFromFile("{", now);
    expect(bad.ok).toBe(false);
    const incomplete = usageItemsFromFile(JSON.stringify({ ai_usage: [{ service: "Antigravity", used_pct: 77.7 }] }), now);
    expect(incomplete.ok).toBe(false);
  });
});
