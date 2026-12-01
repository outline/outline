import styled from "styled-components";
import Button, { Inner } from "./Button";

const ButtonLarge = styled(Button)`
  height: 40px;

  ${Inner} {
    padding: 0 16px;
    min-height: 40px;
  }
`;

export default ButtonLarge;
