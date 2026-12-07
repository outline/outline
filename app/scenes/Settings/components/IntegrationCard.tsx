import { useTranslation } from "react-i18next";
import type { ConfigItem } from "~/hooks/useSettingsConfig";
import Button from "~/components/Button";
import { OptionCard } from "./OptionCard";
import { Status } from "./Status";

type Props = {
  integration: ConfigItem;
  isConnected?: boolean;
};

function IntegrationCard({ integration, isConnected }: Props) {
  const { t } = useTranslation();

  return (
    <OptionCard
      to={integration.path}
      title={integration.name}
      subtitle={integration.description}
      icon={<integration.icon size={32} monochrome={false} />}
      actions={
        <Button as="span" neutral>
          {t("Configure")}
        </Button>
      }
    >
      {isConnected && <Status>{t("Connected")}</Status>}
    </OptionCard>
  );
}

export default IntegrationCard;
