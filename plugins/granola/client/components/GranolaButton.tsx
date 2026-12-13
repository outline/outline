import { useTranslation } from "react-i18next";
import Button, { type Props as ButtonProps } from "~/components/Button";
import useStores from "~/hooks/useStores";
import { GranolaConnectDialog } from "./GranolaConnectDialog";

interface Props extends ButtonProps<"button"> {
  /** Called after the account is connected. */
  onConnect: () => Promise<unknown>;
}

/**
 * Button that opens a dialog to connect a Granola account.
 */
export function GranolaConnectButton({ onConnect, ...rest }: Props) {
  const { t } = useTranslation();
  const { dialogs } = useStores();

  const handleClick = () => {
    dialogs.openModal({
      title: t("Connect Granola"),
      content: <GranolaConnectDialog onConnect={onConnect} />,
    });
  };

  return (
    <Button onClick={handleClick} neutral {...rest}>
      {t("Connect")}
    </Button>
  );
}
