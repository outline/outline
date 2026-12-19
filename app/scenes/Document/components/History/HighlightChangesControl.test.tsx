import { renderToStaticMarkup } from "react-dom/server";
import { ThemeProvider } from "styled-components";
import theme from "@shared/styles/theme";
import { RevisionHelper } from "@shared/utils/RevisionHelper";
import {
  COMPARE_TO_PREVIOUS,
  HighlightChangesControl,
} from "./HighlightChangesControl";

vi.mock("~/hooks/useUserLocale", () => ({ default: () => "en" }));
vi.mock("~/components/ResizingHeightContainer", () => ({
  ResizingHeightContainer: "div",
}));
vi.mock("~/components/InputSelect", () => ({
  InputSelect: ({ label }: { label: string }) => (
    <button type="button">{label}</button>
  ),
}));

describe("HighlightChangesControl", () => {
  it("keeps highlighting available but hides the revision selector for proposals", () => {
    const render = (selectedRevisionId: string) =>
      renderToStaticMarkup(
        <ThemeProvider theme={theme}>
          <HighlightChangesControl
            items={[]}
            selectedRevisionId={selectedRevisionId}
            compareTo={COMPARE_TO_PREVIOUS}
            onCompareToChange={vi.fn()}
            onShowChangesToggle={vi.fn()}
            showChanges
          />
        </ThemeProvider>
      );

    const proposal = render(RevisionHelper.proposalId("123"));
    expect(proposal).toContain("Highlight changes");
    expect(proposal).not.toContain("Compare to");
    expect(render("latest")).toContain("Compare to");
  });
});
