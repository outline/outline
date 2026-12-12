import { MentionType, UnfurlResourceType } from "@shared/types";
import { AsanaUtils } from "./AsanaUtils";

const { Issue, Project } = UnfurlResourceType;

describe("AsanaUtils.parseUrl", () => {
  it.each([
    ["/1/10/project/20/task/30", Issue, "30", "10"],
    ["/1/10/project/20/task/30/comment/40?focus=true", Issue, "30", "10"],
    ["/1/10/task/30", Issue, "30", "10"],
    ["/1/10/home/task/30", Issue, "30", "10"],
    ["/1/10/project/20", Project, "20", "10"],
    ["/1/10/project/20/list/50", Project, "20", "10"],
    ["/0/20/30", Issue, "30", undefined],
    ["/0/20/30/f", Issue, "30", undefined],
    ["/0/0/30/f", Issue, "30", undefined],
    ["/0/20", Project, "20", undefined],
    ["/0/20/board", Project, "20", undefined],
    ["/0/20/20", Project, "20", undefined],
  ])("should parse %s", (path, type, id, workspaceId) => {
    expect(
      AsanaUtils.parseUrl(new URL(`https://app.asana.com${path}`))
    ).toEqual({ type, id, workspaceId });
  });

  it.each([
    "https://app.asana.com/",
    "https://app.asana.com/0/inbox/123",
    "https://app.asana.com/0/portfolio/123/list",
    "https://app.asana.com/1/10/home",
    "https://app.asana.com/1/10/project/20abc",
    "https://asana.com/1/10/task/30",
    "https://app.asana.com.example.com/1/10/task/30",
  ])("should ignore %s", (url) => {
    expect(AsanaUtils.parseUrl(new URL(url))).toBeUndefined();
  });
});

describe("AsanaUtils.mentionType", () => {
  it("should map tasks and projects", () => {
    const base = "https://app.asana.com/1/10/project/20";
    expect(AsanaUtils.mentionType(new URL(`${base}/task/30`))).toBe(
      MentionType.Issue
    );
    expect(AsanaUtils.mentionType(new URL(base))).toBe(MentionType.Project);
  });
});
