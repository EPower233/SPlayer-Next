import { describe, expect, it } from "vitest";
import { parseSongWikiInfo } from "./wiki";
import { cleanLyricSnippets } from "@/apis/search/netease";

describe("song wiki & lyric search parsing", () => {
  it("从 song_wiki_info 解析曲风、语种、BPM、年代与回忆坐标", () => {
    const summary = parseSongWikiInfo({
      data: {
        blocks: [
          {
            code: "SONG_PLAY_ABOUT_SONG_BASIC",
            creatives: [
              {
                uiElement: {
                  mainTitle: { title: "曲风" },
                  textLinks: [{ text: "流行" }, { text: "华语流行" }],
                },
              },
              {
                uiElement: {
                  mainTitle: { title: "语种" },
                  textLinks: [{ text: "国语" }],
                },
              },
              {
                uiElement: {
                  mainTitle: { title: "BPM" },
                  subTitle: { title: "128" },
                },
              },
              {
                uiElement: {
                  mainTitle: { title: "发行时间" },
                  subTitle: { title: "2024-06-01" },
                },
              },
            ],
          },
          {
            code: "SONG_PLAY_ABOUT_MUSIC_MEMORY",
            creatives: [
              {
                resources: [
                  {
                    uiElement: {
                      mainTitle: { title: "初次相遇" },
                      subTitle: { title: "2024 年夏天" },
                    },
                  },
                ],
              },
            ],
          },
        ],
      },
    });

    expect(summary.genres).toEqual(["流行", "华语流行"]);
    expect(summary.languages).toEqual(["国语"]);
    expect(summary.bpm).toBe("128");
    expect(summary.releaseInfo).toBe("2024-06-01");
    expect(summary.memories).toEqual([{ title: "初次相遇", subtitle: "2024 年夏天" }]);
  });

  it("清理歌词搜索片段中的 HTML 标签并去重限流", () => {
    expect(
      cleanLyricSnippets([
        "作词：测试\n<b>晴天</b>的微风吹过\n<b>晴天</b>的微风吹过",
        "第二段 <b>晴天</b> 来了\n第三段\n第四段\n第五段",
      ]),
    ).toEqual(["作词：测试", "晴天的微风吹过", "第二段 晴天 来了", "第三段"]);
  });
});
