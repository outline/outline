import styled from "styled-components";
import { breakpoint } from "@shared/styles/breakpoint";
import { MOBILE_TOUCH_TARGET } from "@shared/constants";
import Button, { Inner } from "./Button";

const ButtonLarge = styled(Button)`
  height: 40px;

  ${Inner} {
    padding: 0 16px;
    min-height: 40px;
  }

  ${breakpoint("mobile", "tablet")`
    height: ${MOBILE_TOUCH_TARGET}px;

    ${Inner} {
      min-height: ${MOBILE_TOUCH_TARGET}px;
    }
  `};
`;

export default ButtonLarge;
