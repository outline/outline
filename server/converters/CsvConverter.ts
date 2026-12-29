import { parse } from "@fast-csv/parse";
import { escapeRegExp } from "es-toolkit/compat";
import { FileImportError } from "@server/errors";
import { BaseConverter } from "./BaseConverter";

const MAX_PADDED_CELLS = 1_000_000;

/**
 * Converts delimiter separated values (CSV, TSV) to a markdown table.
 */
export class CsvConverter extends BaseConverter {
  /**
   * Convert a CSV file to a markdown table.
   *
   * @param content The CSV file content.
   * @returns A markdown table representation.
   */
  public static async toMarkdown(content: Buffer | string): Promise<string> {
    return new Promise((resolve, reject) => {
      const text = this.bufferToString(content).trim();
      const textLines = text.split("\n");

      // Find the first non-empty line to determine the delimiter
      const firstNonEmptyLine =
        textLines.find((line) => line.trim().length > 0) || "";

      // Determine the separator used in the CSV file based on number of occurrences of each separator on first line
      const delimiter = [";", ",", "\t"].reduce(
        (acc, separator) => {
          const count = (
            firstNonEmptyLine.match(new RegExp(escapeRegExp(separator), "g")) ||
            []
          ).length;
          return count > acc.count ? { count, separator } : acc;
        },
        { count: 0, separator: "," }
      ).separator;

      const lines: string[][] = [];
      const stream = parse({ delimiter })
        .on("error", (error) => {
          reject(
            FileImportError(`There was an error parsing the CSV file: ${error}`)
          );
        })
        .on("data", (row) => lines.push(row))
        .on("end", () => {
          // Filter out completely empty rows
          const nonEmptyLines = lines.filter((row) =>
            row.some((cell) => cell.trim() !== "")
          );

          if (nonEmptyLines.length === 0) {
            resolve("");
            return;
          }

          // Check if all rows have a trailing empty cell (trailing comma artifact)
          // Only trim if ALL non-empty rows end with an empty cell
          // Every row has a non-empty cell, so the inner loop always stops.
          let trailingEmpty = Infinity;
          for (const row of nonEmptyLines) {
            let count = 0;
            while (
              count < trailingEmpty &&
              row[row.length - 1 - count].trim() === ""
            ) {
              count++;
            }
            trailingEmpty = count;
          }
          const trimmedLines = nonEmptyLines.map((row) =>
            row.slice(0, row.length - trailingEmpty)
          );

          // Find the most common column count
          const columnCounts = new Map<number, number>();
          for (const row of trimmedLines) {
            if (row.length > 0) {
              columnCounts.set(
                row.length,
                (columnCounts.get(row.length) || 0) + 1
              );
            }
          }

          // Get the column count that appears most frequently
          let expectedColumns = 0;
          let maxFrequency = 0;
          for (const [count, frequency] of columnCounts) {
            if (frequency > maxFrequency) {
              maxFrequency = frequency;
              expectedColumns = count;
            }
          }

          // Find the first row with the expected column count (this is the header)
          const headerIndex = trimmedLines.findIndex(
            (row) => row.length === expectedColumns
          );
          if (headerIndex === -1) {
            resolve("");
            return;
          }

          // Rows before the header, such as a report title, become paragraphs.
          const intro = trimmedLines
            .slice(0, headerIndex)
            .map((row) =>
              escapeCell(row.filter((cell) => cell.trim()).join(" "), "\\\n")
            )
            .join("\n\n");

          // Pad every row to the widest row so no cell is dropped.
          const rows = trimmedLines.slice(headerIndex);
          const width = rows.reduce((max, row) => Math.max(max, row.length), 0);

          // One very wide row would otherwise pad every other row to its width.
          const cells = rows.reduce((sum, row) => sum + row.length, 0);
          if (width * rows.length - cells > MAX_PADDED_CELLS) {
            reject(
              FileImportError(
                "The CSV file has too many rows of different lengths to import as a table."
              )
            );
            return;
          }
          const toLine = (row: string[]) =>
            `| ${Array.from({ length: width }, (_, i) =>
              escapeCell(row[i] ?? "", "<br>")
            ).join(" | ")} |`;

          const [headerLine, ...table] = rows.map(toLine);
          const separatorLine = `| ${Array(width).fill("---").join(" | ")} |`;

          resolve(
            `${intro ? `${intro}\n\n` : ""}${headerLine}\n${separatorLine}\n${table.join("\n")}\n`
          );
        });

      stream.write(text);
      stream.end();
    });
  }
}

/**
 * Escapes text so markdown shows it as plain text on a single line.
 *
 * @param text the raw text.
 * @param lineBreak the markdown to use for each newline in the text.
 * @returns the escaped text.
 */
function escapeCell(text: string, lineBreak: string): string {
  return text
    .split(/\r\n|\r|\n/)
    .map((line) =>
      line
        .replace(/[\\|`*_~[\]<>$=:&!]/g, "\\$&")
        .replace(/^(\s*)([#+-])/, "$1\\$2")
        .replace(/^(\s*(?:\d+|[a-z]))([.)])/i, "$1\\$2")
    )
    .join(lineBreak);
}
