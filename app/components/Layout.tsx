import { AnimatePresence } from "framer-motion";
import { observer } from "mobx-react";
import * as React from "react";
import type { DefaultTheme } from "styled-components";
import styled from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { s } from "@shared/styles";
import Flex from "~/components/Flex";
import { LoadingIndicatorBar } from "~/components/LoadingIndicator";
import { FallbackPageTitle } from "~/components/PageTitle";
import { useRightSidebarContent } from "~/components/RightSidebarContext";
import { SidebarCollapsedProvider } from "~/components/SidebarCollapsedContext";
import SkipNavContent from "~/components/SkipNavContent";
import SkipNavLink from "~/components/SkipNavLink";
import env from "~/env";
import useStores from "~/hooks/useStores";
import { mobileSidebarWidth } from "~/styles";
import { drawerTransition } from "~/styles/animations";

/**
 * Ref to the main content element, so that the mobile sidebar can move it during a drag.
 * Only one layout is mounted at a time.
 */
export const contentRef = React.createRef<HTMLDivElement>();

type Props = {
  /** Main content to render in the layout. */
  children?: React.ReactNode;
  /** Page title to display in the browser tab. Defaults to app name if not provided. */
  title?: string;
  /** Left sidebar content. */
  sidebar?: React.ReactNode;
  /** Whether the sidebar can be collapsed, defaults to true. */
  sidebarCanCollapse?: boolean;
  ref?: React.Ref<HTMLDivElement>;
};

function Layout({
  title,
  children,
  sidebar,
  sidebarCanCollapse = true,
  ref,
}: Props) {
  const { ui } = useStores();
  const showSidebar = !!sidebar && !ui.sidebarHidden;
  const sidebarCollapsed =
    !showSidebar || (ui.sidebarIsClosed && sidebarCanCollapse);
  const sidebarRight = useRightSidebarContent();

  return (
    <FallbackPageTitle title={title ? title : env.APP_NAME}>
      <SidebarCollapsedProvider value={showSidebar && sidebarCollapsed}>
        <Container column auto ref={ref}>
          <SkipNavLink />

          {ui.progressBarVisible && <LoadingIndicatorBar />}

          <Container auto>
            {showSidebar && sidebar}

            <SkipNavContent />
            <Content
              auto
              justify="center"
              role="main"
              ref={contentRef}
              $pushed={showSidebar && ui.mobileSidebarVisible}
              $isResizing={ui.sidebarIsResizing}
              $sidebarCollapsed={sidebarCollapsed}
              $hasSidebar={showSidebar}
              style={
                sidebarCollapsed
                  ? undefined
                  : {
                      marginInlineStart: `${ui.sidebarWidth}px`,
                    }
              }
            >
              {children}
            </Content>

            <AnimatePresence initial={false}>{sidebarRight}</AnimatePresence>
          </Container>
        </Container>
      </SidebarCollapsedProvider>
    </FallbackPageTitle>
  );
}

const Container = styled(Flex)`
  background: ${s("background")};
  position: relative;
  width: 100%;
  min-height: 100%;
`;

type ContentProps = {
  $isResizing?: boolean;
  $sidebarCollapsed?: boolean;
  $hasSidebar?: boolean;
  $pushed?: boolean;
  theme: DefaultTheme;
};

const Content = styled(Flex)<ContentProps>`
  margin: 0;
  transition: ${(props) =>
    props.$isResizing ? "none" : `margin-inline-start 100ms ease-out`};

  @media print {
    margin: 0 !important;
  }

  ${breakpoint("mobile", "tablet")`
    margin-inline-start: 0 !important;
    transition: translate ${drawerTransition}, transform ${drawerTransition};

    /* The open sidebar pushes the content off the screen. No value at rest, as a
       translate makes the content the containing block of fixed descendants. */
    ${(props: ContentProps) =>
      props.$pushed &&
      `
      translate: ${mobileSidebarWidth};

      [dir="rtl"] & {
        translate: calc(-1 * ${mobileSidebarWidth});
      }
    `}
  `}

  ${breakpoint("tablet")`
    ${(props: ContentProps) =>
      props.$hasSidebar &&
      props.$sidebarCollapsed &&
      `margin-inline-start: ${props.theme.sidebarCollapsedWidth}px;`}
  `};
`;

export default observer(Layout);
