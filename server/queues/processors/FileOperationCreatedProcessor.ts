import { FileOperationFormat, FileOperationType } from "@shared/types";
import { FileOperation } from "@server/models";
import type {
  Context,
  Event as TEvent,
  FileOperationEvent,
} from "@server/types";
import ExportHTMLZipTask from "../tasks/ExportHTMLZipTask";
import ExportJSONTask from "../tasks/ExportJSONTask";
import ExportMarkdownZipTask from "../tasks/ExportMarkdownZipTask";
import ExportOKFZipTask from "../tasks/ExportOKFZipTask";
import ExportTextBundleZipTask from "../tasks/ExportTextBundleZipTask";
import BaseProcessor from "./BaseProcessor";

export default class FileOperationCreatedProcessor extends BaseProcessor {
  static applicableEvents: TEvent["name"][] = ["fileOperations.create"];

  async perform(ctx: Context, event: FileOperationEvent) {
    const fileOperation = await FileOperation.unscoped().findByPk(
      event.modelId,
      {
        rejectOnEmpty: true,
      }
    );

    // Imports no longer flow through FileOperation — both JSON and Markdown
    // zip imports run through the API-import pipeline (`imports.create` →
    // {Markdown,JSON}APIImportTask). This dispatcher only handles exports.
    if (fileOperation.type === FileOperationType.Export) {
      switch (fileOperation.format) {
        case FileOperationFormat.HTMLZip:
          await new ExportHTMLZipTask().schedule(ctx, {
            fileOperationId: event.modelId,
          });
          break;
        case FileOperationFormat.MarkdownZip:
          await new ExportMarkdownZipTask().schedule(ctx, {
            fileOperationId: event.modelId,
          });
          break;
        case FileOperationFormat.OKFZip:
          await new ExportOKFZipTask().schedule(ctx, {
            fileOperationId: event.modelId,
          });
          break;
        case FileOperationFormat.TextBundleZip:
          await new ExportTextBundleZipTask().schedule(ctx, {
            fileOperationId: event.modelId,
          });
          break;
        case FileOperationFormat.JSON:
          await new ExportJSONTask().schedule(ctx, {
            fileOperationId: event.modelId,
          });
          break;
        default:
      }
    }
  }
}
