import emails from "@server/emails/templates";
import type { Context } from "@server/types";
import { BaseTask } from "./base/BaseTask";

type Props = {
  templateName: string;
  props: Record<string, unknown>;
};

export default class EmailTask extends BaseTask<Props> {
  public async perform(
    ctx: Context,
    { templateName, props, ...metadata }: Props
  ) {
    const EmailClass = emails[templateName];
    if (!EmailClass) {
      throw new Error(
        `Email task "${templateName}" template does not exist. Check the file name matches the class name.`
      );
    }

    const email = new EmailClass(props, metadata);
    return email.send();
  }
}
