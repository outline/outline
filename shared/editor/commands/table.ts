import { GapCursor } from "prosemirror-gapcursor";
import type { Node, NodeType } from "prosemirror-model";
import { Slice } from "prosemirror-model";
import type { Command, EditorState, Transaction } from "prosemirror-state";
import { TextSelection } from "prosemirror-state";
import {
  CellSelection,
  addRow,
  isInTable,
  selectedRect,
  tableNodeTypes,
  toggleHeader,
  addColumn,
  deleteTable,
  moveTableColumn,
  mergeCells,
  removeColumn,
  removeRow,
  splitCell,
  TableMap,
  type TableRect,
} from "prosemirror-tables";
import { ProsemirrorHelper } from "../../utils/ProsemirrorHelper";
import { CSVHelper } from "../../utils/csv";
import { isCurrency, parseCurrency } from "../../utils/currency";
import { parseDate } from "../../utils/date";
import { isIPv4Address, parseIPv4 } from "../../utils/ip";
import { chainTransactions } from "../lib/chainTransactions";
import {
  getFilteredTableRows,
  openTableFilterMenu,
  remapTableColumnFilters,
} from "../plugins/TableFilterPlugin";
import {
  getAllSelectedColumns,
  canMergeCells,
  getAllSelectedRows,
  getCellsInColumn,
  getCellsInRow,
  getCellsInSelectedColumns,
  getCellsInSelectedRows,
  isHeaderEnabled,
  isTableSelected,
  getWidthFromDom,
  getWidthFromNodes,
  getRowIndex,
  getColumnIndex,
  tableHasRowspan,
} from "../queries/table";
import { type NodeAttrMark, TableLayout } from "../types";
import { collapseSelection } from "./collapseSelection";
import { RowSelection } from "../selection/RowSelection";
import { ColumnSelection } from "../selection/ColumnSelection";
import type { Attrs } from "prosemirror-model";
import { find, isUndefined } from "es-toolkit/compat";

/**
 * Restores column selection after a table operation that may have changed cell
 * positions or content.
 *
 * @param tr The transaction to update.
 * @param tableStart The position inside the table (after the table node).
 * @param columnIndex The column index to select.
 */
function restoreColumnSelection(
  tr: Transaction,
  tableStart: number,
  columnIndex: number
): void {
  const table = tr.doc.nodeAt(tableStart - 1);
  if (table) {
    const $pos = tr.doc.resolve(tableStart + TableMap.get(table).map[0]);
    tr.setSelection(ColumnSelection.fromIndex($pos, columnIndex));
  }
}

/**
 * Add a column to a table, moving the column filters after it.
 *
 * @param tr The transaction to update.
 * @param rect The table rect.
 * @param position The index to insert the column at.
 * @returns The transaction.
 */
function addColumnWithFilters(
  tr: Transaction,
  rect: TableRect,
  position: number
): Transaction {
  return remapTableColumnFilters(
    addColumn(tr, rect, position),
    rect.tableStart - 1,
    (column) => (column >= position ? column + 1 : column)
  );
}

/**
 * A command that places a text cursor at the start of the cell at the given row
 * and column index within the table that begins at the given position. Used
 * after inserting a row or column so that the selection lands inside the newly
 * inserted cell rather than the shifted neighbouring one.
 *
 * @param tableStart The position inside the table (after the table node).
 * @param rowIndex The row index of the target cell.
 * @param columnIndex The column index of the target cell.
 * @returns The command.
 */
function setCursorInCell(
  tableStart: number,
  rowIndex: number,
  columnIndex: number
): Command {
  return (state, dispatch) => {
    const table = state.doc.nodeAt(tableStart - 1);
    if (!table) {
      return false;
    }
    const map = TableMap.get(table);
    if (rowIndex >= map.height || columnIndex >= map.width) {
      return false;
    }
    const pos = map.positionAt(rowIndex, columnIndex, table);
    const $pos = state.doc.resolve(tableStart + pos + 1);
    dispatch?.(state.tr.setSelection(TextSelection.near($pos)));
    return true;
  };
}

export function createTable({
  rowsCount,
  colsCount,
  colWidth,
}: {
  /** The number of rows in the table. */
  rowsCount: number;
  /** The number of columns in the table. */
  colsCount: number;
  /** The widths of each column in the table. */
  colWidth: number;
}): Command {
  return (state, dispatch, view) => {
    if (dispatch) {
      const offset = state.tr.selection.anchor + 1;
      const { $from } = state.selection;

      // Fit the columns to the block, which is narrower in a notice or list.
      const block = $from.depth > 0 ? view?.nodeDOM($from.before()) : null;
      const width =
        block instanceof HTMLElement && block.clientWidth
          ? Math.min(colWidth, Math.floor(block.clientWidth / colsCount))
          : colWidth;
      const nodes = createTableInner(state, rowsCount, colsCount, width);
      const tr = state.tr.replaceSelectionWith(nodes).scrollIntoView();
      const resolvedPos = tr.doc.resolve(offset);
      tr.setSelection(TextSelection.near(resolvedPos));
      dispatch(tr);
    }
    return true;
  };
}

export function createTableInner(
  state: EditorState,
  rowsCount: number,
  colsCount: number,
  colWidth?: number,
  withHeaderRow = true,
  cellContent?: Node
) {
  const types = tableNodeTypes(state.schema);
  const headerCells: Node[] = [];
  const cells: Node[] = [];
  const rows: Node[] = [];

  const createCell = (cellType: NodeType, attrs: Attrs | null) =>
    cellContent
      ? cellType.createChecked(attrs, cellContent)
      : cellType.createAndFill(attrs);

  for (let index = 0; index < colsCount; index += 1) {
    const attrs =
      colWidth && index < colsCount - 1
        ? {
            colwidth: [colWidth],
            colspan: 1,
            rowspan: 1,
          }
        : null;
    const cell = createCell(types.cell, attrs);

    if (cell) {
      cells.push(cell);
    }

    if (withHeaderRow) {
      const headerCell = createCell(types.header_cell, attrs);

      if (headerCell) {
        headerCells.push(headerCell);
      }
    }
  }

  for (let index = 0; index < rowsCount; index += 1) {
    rows.push(
      types.row.createChecked(
        null,
        withHeaderRow && index === 0 ? headerCells : cells
      )
    );
  }

  return types.table.createChecked(null, rows);
}

export function exportTable({
  fileName,
}: {
  format: string;
  fileName: string;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);
      const table: Node[][] = [];

      for (let r = 0; r < rect.map.height; r++) {
        const cells = [];
        for (let c = 0; c < rect.map.width; c++) {
          const cell = state.doc.nodeAt(
            rect.tableStart + rect.map.map[r * rect.map.width + c]
          );
          if (cell) {
            cells.push(cell);
          }
        }
        table.push(cells);
      }

      const csv = table
        .map((row) =>
          row
            .map((cell) => {
              let value = ProsemirrorHelper.toPlainText(cell);

              // Escape double quotes by doubling them
              if (value.includes('"')) {
                value = value.replace(new RegExp('"', "g"), '""');
              }

              // Avoid cell content being interpreted as formulas by adding a leading single quote
              value = CSVHelper.sanitizeValue(value);

              return `"${value}"`;
            })
            .join(",")
        )
        .join("\n");

      // UTF-8 BOM lets Excel detect the encoding when the file is opened directly.
      const blob = new Blob(["\uFEFF", csv], {
        type: "text/csv;charset=utf-8;",
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(url);
    }

    return true;
  };
}

/**
 * A Commands that distributes the width of all selected columns evenly between them in the current table selection.
 *
 *
 * @returns {Command}
 */
export function distributeColumns(): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state) || !dispatch) {
      return false;
    }

    const rect = selectedRect(state);
    const { tr, doc } = state;
    const { map } = rect;
    const selectedColumns = getAllSelectedColumns(state);
    if (selectedColumns.length <= 1) {
      return false;
    }

    const hasNullWidth = selectedColumns.some((colIndex) =>
      isNullWidth({ state, colIndex })
    );

    // whenever we can, we want to take the column width that prose-mirror sets
    // since that will always be accurate, when set
    const totalWidth = hasNullWidth
      ? getWidthFromDom({ view, rect, selectedColumns })
      : getWidthFromNodes({ state, selectedColumns });

    if (totalWidth < 1) {
      return false;
    }

    const evenWidth = totalWidth / selectedColumns.length;
    const isLastColSelected = selectedColumns.includes(map.width - 1);

    const tableNode = doc.nodeAt(rect.tableStart - 1);
    const isFullWidth = tableNode?.attrs.layout === TableLayout.fullWidth;

    for (let row = 0; row < map.height; row++) {
      const cellsInRow = getCellsInRow(row)(state);
      if (!cellsInRow || cellsInRow.length < 1) {
        continue;
      }

      selectedColumns.forEach((colIndex) => {
        const pos = cellsInRow[colIndex];
        const cell = pos !== undefined ? doc.nodeAt(pos) : null;
        if (!cell) {
          return;
        }

        const isLastColumn = colIndex === map.width - 1;
        const shouldKeepNull =
          isLastColumn && isLastColSelected && isFullWidth && hasNullWidth;

        tr.setNodeMarkup(pos, undefined, {
          ...cell.attrs,
          colwidth: shouldKeepNull ? null : [evenWidth],
        });
      });
    }

    dispatch(tr);
    return true;
  };
}

/**
 * Determines whether the width of a specified column is null.
 *
 * @param state - The current editor state.
 * @param colIndex - The index of the column to check.
 *
 * @returns {boolean} True if the column width is null, false otherwise.
 */
function isNullWidth({
  state,
  colIndex,
}: {
  state: EditorState;
  colIndex: number;
}): boolean {
  const firstRowCells = getCellsInRow(0)(state);
  const cell =
    firstRowCells?.[colIndex] !== undefined
      ? state.doc.nodeAt(firstRowCells[colIndex])
      : null;

  const colwidth = cell?.attrs.colwidth;
  return !colwidth?.[0];
}

export function sortTable({
  index,
  direction,
}: {
  index: number;
  direction: "asc" | "desc";
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    // Cannot sort tables with rowspan as it would break the table structure
    if (tableHasRowspan(state)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);

      // Build rows with both:
      // - columnMap: maps column index to cell (for sorting lookup, handles colspan)
      // - cells: unique cells in order (for row reconstruction)
      interface TableRow {
        columnMap: Map<number, Node>;
        cells: Node[];
      }

      const rows: TableRow[] = [];

      for (let r = 0; r < rect.map.height; r++) {
        const columnMap = new Map<number, Node>();
        const cells: Node[] = [];
        const seenPositions = new Set<number>();

        for (let c = 0; c < rect.map.width; c++) {
          const pos = rect.map.map[r * rect.map.width + c];
          const cell = state.doc.nodeAt(rect.tableStart + pos);

          if (cell) {
            // Map this column index to its cell (for sorting lookup)
            columnMap.set(c, cell);

            // Only add each unique cell once to the cells array (for row reconstruction)
            if (!seenPositions.has(pos)) {
              seenPositions.add(pos);
              cells.push(cell);
            }
          }
        }
        rows.push({ columnMap, cells });
      }

      const hasHeaderRow = rows[0].cells.every(
        (cell) => cell.type === state.schema.nodes.th
      );

      // remove the header row
      const header = hasHeaderRow ? rows.shift() : undefined;

      // Helper to get cell content at column index
      const getCellContent = (row: TableRow): string =>
        row.columnMap.get(index)?.textContent ?? "";

      // column data before sort
      const columnData = rows.map(getCellContent);

      // determine sorting type: date, currency, IP address, number, or text
      let compareAsDate = false;
      let compareAsCurrency = false;
      let compareAsIP = false;
      let compareAsNumber = false;

      const nonEmptyCells = columnData
        .map((content) => content.trim())
        .filter((content): content is string => content.length > 0);
      if (nonEmptyCells.length > 0) {
        // Dates require every cell to match; `every` short-circuits on the first
        // miss, so the expensive date parsing is skipped for non-date columns.
        compareAsDate = nonEmptyCells.every((cell) => parseDate(cell) !== null);

        if (!compareAsDate) {
          // Tally the remaining candidate types in a single pass. The checks are
          // mutually exclusive and ordered by priority — IP must come before the
          // number check, as IPs would otherwise be parsed as truncated numbers.
          let currencyCount = 0;
          let ipCount = 0;
          let numberCount = 0;
          for (const cell of nonEmptyCells) {
            if (isCurrency(cell)) {
              currencyCount++;
            } else if (isIPv4Address(cell)) {
              ipCount++;
            } else if (!isNaN(parseFloat(cell))) {
              numberCount++;
            }
          }

          // Treat as a type if at least 2 cells match and they form a majority.
          const isMajority = (count: number) =>
            count >= 2 && count / nonEmptyCells.length >= 0.5;
          if (isMajority(currencyCount)) {
            compareAsCurrency = true;
          } else if (isMajority(ipCount)) {
            compareAsIP = true;
          } else if (isMajority(numberCount)) {
            compareAsNumber = true;
          }
        }
      }

      // Extracts a comparable value for the detected column type. Returns null
      // for empty or non-matching cells, which always sort to the end.
      const getSortValue = (content: string): number | string | null => {
        if (!content) {
          return null;
        }
        if (compareAsDate) {
          return parseDate(content)?.getTime() ?? null;
        }
        if (compareAsCurrency) {
          return parseCurrency(content);
        }
        if (compareAsIP) {
          return parseIPv4(content);
        }
        if (compareAsNumber) {
          const num = parseFloat(content);
          return isNaN(num) ? null : num;
        }
        return content;
      };

      // Sort rows based on column at index. The comparator is direction-aware
      // rather than reversing afterwards, so the sort stays stable in both
      // directions — equal cells keep their prior order, which lets sorts be
      // chained to build a multi-key order (e.g. sort by IP, then by VLAN).
      const directionMultiplier = direction === "desc" ? -1 : 1;
      rows.sort((a, b) => {
        const aValue = getSortValue(getCellContent(a));
        const bValue = getSortValue(getCellContent(b));

        // empty or non-matching cells always go to the end, regardless of direction
        if (aValue === null) {
          return bValue === null ? 0 : 1;
        }
        if (bValue === null) {
          return -1;
        }

        const result =
          typeof aValue === "string"
            ? aValue.localeCompare(bValue as string)
            : aValue - (bValue as number);
        return directionMultiplier * result;
      });

      // check if column data changed, if not then do not replace table
      if (columnData.join() === rows.map(getCellContent).join()) {
        return true;
      }

      // add the header row back
      if (header) {
        rows.unshift(header);
      }

      // create the new table
      const tableRows = [];
      for (let i = 0; i < rows.length; i += 1) {
        tableRows.push(
          state.schema.nodes.tr.createChecked(null, rows[i].cells)
        );
      }

      // replace the original table with this sorted one
      const nodes = state.schema.nodes.table.createChecked(
        rect.table.attrs,
        tableRows
      );
      const { tr } = state;

      tr.replaceRangeWith(
        rect.tableStart - 1,
        rect.tableStart - 1 + rect.table.nodeSize,
        nodes
      );

      restoreColumnSelection(tr, rect.tableStart, index);
      dispatch(tr.scrollIntoView());
    }
    return true;
  };
}

/**
 * A command that safely adds a row taking into account any existing heading column at the top of
 * the table, and preventing it moving "into" the table.
 *
 * @param index The index to add the row at, if undefined the current selection is used
 * @returns The command
 */
export function addRowBefore({ index }: { index?: number }): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const isHeaderRowEnabled = isHeaderEnabled(state, "row", rect);
    const position = index !== undefined ? index : rect.left;

    // Special case when adding row to the beginning of the table to ensure the header does not
    // move inwards.
    const headerSpecialCase = position === 0 && isHeaderRowEnabled;

    // Determine which row to copy alignment from (using original table indices)
    // When inserting at position 0, copy from original row 0
    // When inserting at other positions, copy from the row above (position - 1)
    const copyFromRow = position === 0 ? 0 : position - 1;

    chainTransactions(
      headerSpecialCase ? toggleHeader("row") : undefined,
      (s, d) =>
        !!d?.(addRowWithAlignment(s.tr, rect, position, copyFromRow, s)),
      headerSpecialCase ? toggleHeader("row") : undefined,
      setCursorInCell(rect.tableStart, position, 0)
    )(state, dispatch, view);

    return true;
  };
}

/**
 * A command that deletes the selected rows. Rows that are only part of the
 * selection because a merged cell spans into them are kept, and the merged
 * cell is shortened instead.
 *
 * @returns The command
 */
export function deleteRows(): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);

    // A selection across rows that a filter hides does not delete them, as the
    // reader cannot see them.
    const filtered = getFilteredTableRows(state, rect.tableStart - 1);
    const rows = getAllSelectedRows(state).filter((row) => !filtered.has(row));
    if (!rows.length || rows.length >= rect.map.height) {
      return false;
    }

    if (dispatch) {
      const { tr } = state;
      for (const row of rows.reverse()) {
        const table = tr.doc.nodeAt(rect.tableStart - 1);
        if (!table) {
          return false;
        }
        removeRow(tr, { ...rect, table, map: TableMap.get(table) }, row);
      }
      dispatch(tr);
    }
    return true;
  };
}

/**
 * A command that deletes the selected columns. Columns that are only part of
 * the selection because a merged cell spans into them are kept, and the
 * merged cell is narrowed instead.
 *
 * @returns The command
 */
export function deleteColumns(): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const columns = getAllSelectedColumns(state);
    if (columns.length >= rect.map.width) {
      return false;
    }

    if (dispatch) {
      const { tr } = state;
      for (const column of columns.reverse()) {
        const table = tr.doc.nodeAt(rect.tableStart - 1);
        if (!table) {
          return false;
        }
        removeColumn(tr, { ...rect, table, map: TableMap.get(table) }, column);
      }
      remapTableColumnFilters(tr, rect.tableStart - 1, (column) => {
        if (columns.includes(column)) {
          return undefined;
        }
        return column - columns.filter((removed) => removed < column).length;
      });
      dispatch(tr);
    }
    return true;
  };
}

/**
 * A command that deletes the current selected row, if any.
 *
 * @returns The command
 */
export function deleteRowSelection(): Command {
  return (state, dispatch) => {
    if (
      state.selection instanceof CellSelection &&
      state.selection.isRowSelection()
    ) {
      return deleteRows()(state, dispatch);
    }
    return false;
  };
}

/**
 * A command that deletes the current selected column, if any.
 *
 * @returns The command
 */
export function deleteColSelection(): Command {
  return (state, dispatch) => {
    if (
      state.selection instanceof CellSelection &&
      state.selection.isColSelection()
    ) {
      return deleteColumns()(state, dispatch);
    }
    return false;
  };
}

/**
 * A command that safely adds a column taking into account any existing heading column on the far
 * left of the table, and preventing it moving "into" the table.
 *
 * @param index The index to add the column at, if undefined the current selection is used
 * @returns The command
 */
export function addColumnBefore({ index }: { index?: number }): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const isHeaderColumnEnabled = isHeaderEnabled(state, "column", rect);
    const position = index !== undefined ? index : rect.left;

    // Special case when adding column to the beginning of the table to ensure the header does not
    // move inwards.
    const headerSpecialCase = position === 0 && isHeaderColumnEnabled;

    chainTransactions(
      headerSpecialCase ? toggleHeader("column") : undefined,
      (s, d) => !!d?.(addColumnWithFilters(s.tr, rect, position)),
      headerSpecialCase ? toggleHeader("column") : undefined,
      setCursorInCell(rect.tableStart, 0, position)
    )(state, dispatch, view);

    return true;
  };
}

/**
 * A command that adds a row after the given index (or the current selection),
 * copying alignment from the row above and placing the cursor in the new row.
 *
 * @param index The index of the row to add after, if undefined the current selection is used
 * @returns The command
 */
export function addRowAfter({ index }: { index?: number }): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const position = index !== undefined ? index + 1 : rect.bottom;

    // Copy alignment from the row above the insertion point.
    const copyFromRow = position - 1;

    chainTransactions(
      (s, d) =>
        !!d?.(addRowWithAlignment(s.tr, rect, position, copyFromRow, s)),
      setCursorInCell(rect.tableStart, position, 0)
    )(state, dispatch, view);

    return true;
  };
}

/**
 * A command that adds a column after the given index (or the current selection),
 * placing the cursor in the new column.
 *
 * @param index The index of the column to add after, if undefined the current selection is used
 * @returns The command
 */
export function addColumnAfter({ index }: { index?: number }): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const position = index !== undefined ? index + 1 : rect.right;

    chainTransactions(
      (s, d) => !!d?.(addColumnWithFilters(s.tr, rect, position)),
      setCursorInCell(rect.tableStart, 0, position)
    )(state, dispatch, view);

    return true;
  };
}

export function addRowAndMoveSelection({
  index,
}: {
  index?: number;
} = {}): Command {
  return (state, dispatch, view) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const cells = getCellsInColumn(0)(state);

    // If the cursor is at the beginning of the first column then insert row
    // above instead of below.
    if (rect.left === 0 && view?.endOfTextblock("backward", state)) {
      const indexBefore = index !== undefined ? index - 1 : rect.top;
      // Copy alignment from the current row (which will be pushed down)
      const copyFromRow = indexBefore;
      dispatch?.(
        addRowWithAlignment(state.tr, rect, indexBefore, copyFromRow, state)
      );
      return true;
    }

    const indexAfter = index !== undefined ? index + 1 : rect.bottom;
    // Copy alignment from the row above the insertion point
    const copyFromRow = indexAfter > 0 ? indexAfter - 1 : undefined;
    const tr = addRowWithAlignment(
      state.tr,
      rect,
      indexAfter,
      copyFromRow,
      state
    );

    // Special case when adding row to the end of the table as the calculated
    // rect does not include the row that we just added.
    if (indexAfter !== rect.map.height) {
      const pos = cells[Math.min(cells.length - 1, indexAfter)];
      const $pos = tr.doc.resolve(pos);
      dispatch?.(tr.setSelection(TextSelection.near($pos)));
    } else {
      const $pos = tr.doc.resolve(rect.tableStart + rect.table.nodeSize);
      dispatch?.(tr.setSelection(TextSelection.near($pos)));
    }

    return true;
  };
}

/**
 * Set column attributes. Passed attributes will be merged with existing.
 *
 * @param attrs The attributes to set
 * @returns The command
 */
export function setColumnAttr({
  index,
  alignment,
}: {
  index: number;
  alignment: string;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);
      // Apply to every selected column so that aligning a span of columns – or a
      // column whose header cell spans multiple columns – affects all of them,
      // not just the first.
      const cells = getCellsInSelectedColumns(state, index);
      let tr = state.tr;
      cells.forEach((pos) => {
        const node = state.doc.nodeAt(pos);
        tr = tr.setNodeMarkup(pos, undefined, {
          ...node?.attrs,
          alignment,
        });
      });

      restoreColumnSelection(tr, rect.tableStart, index);
      dispatch(tr);
    }
    return true;
  };
}

/**
 * Set row attributes. Passed attributes will be merged with existing.
 *
 * Note: Cell alignment is a per-cell attribute, so aligning a row cannot be
 * represented in the markdown serialization of the table (which only supports
 * per-column alignment) – it is preserved in the collaborative document.
 *
 * @param attrs The attributes to set
 * @returns The command
 */
export function setRowAttr({
  index,
  alignment,
}: {
  index: number;
  alignment: string;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);
      // Apply to every selected row so that aligning a span of rows – or a row
      // whose cell spans multiple rows – affects all of them, not just the first.
      const cells = getCellsInSelectedRows(state, index);
      let tr = state.tr;
      cells.forEach((pos) => {
        const node = state.doc.nodeAt(pos);
        tr = tr.setNodeMarkup(pos, undefined, {
          ...node?.attrs,
          alignment,
        });
      });

      // Preserve the original row selection after aligning.
      const $pos = tr.doc.resolve(rect.tableStart + rect.map.map[0]);
      tr.setSelection(RowSelection.fromIndex($pos, index));

      dispatch(tr);
    }
    return true;
  };
}

/**
 * Set table attributes. Passed attributes will be merged with existing.
 *
 * @param attrs The attributes to set
 * @returns The command
 */
export function setTableAttr(attrs: { layout: TableLayout | null }): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    if (dispatch) {
      const { tr } = state;
      const rect = selectedRect(state);

      tr.setNodeMarkup(rect.tableStart - 1, undefined, {
        ...rect.table.attrs,
        ...attrs,
      }).setSelection(TextSelection.near(tr.doc.resolve(rect.tableStart)));
      dispatch(tr);
      return true;
    }
    return false;
  };
}

/**
 * A command that moves a column of the table, keeping the column filters on
 * the columns they apply to.
 *
 * @param from The index of the column to move.
 * @param to The index to move the column to.
 * @returns The command
 */
export function moveColumn({
  from,
  to,
}: {
  from: number;
  to: number;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const rect = selectedRect(state);
    const order = Array.from({ length: rect.map.width }, (_, index) => index);
    order.splice(to, 0, ...order.splice(from, 1));

    return moveTableColumn({ from, to })(
      state,
      dispatch
        ? (tr) =>
            dispatch(
              remapTableColumnFilters(tr, rect.tableStart - 1, (column) =>
                order.indexOf(column)
              )
            )
        : undefined
    );
  };
}

/**
 * A command that opens the filter menu for a column of the table.
 *
 * @param index The index of the column.
 * @returns The command
 */
export function openTableFilter({ index }: { index: number }): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);
      if (index < 0 || index >= rect.map.width) {
        return false;
      }

      // Collapse the column selection so that its toolbar closes.
      const $cell = state.doc.resolve(
        rect.tableStart + rect.map.map[index] + 1
      );
      dispatch(
        openTableFilterMenu(state.tr.setSelection(TextSelection.near($cell)), {
          pos: rect.tableStart - 1,
          column: index,
        })
      );
    }
    return true;
  };
}

/**
 * Select a row in the table.
 *
 * @param index The index of the row to select.
 * @param expand Whether to extend the existing selection to include every row
 * between its anchor and the given row.
 * @returns A command that selects the row.
 */
export function selectRow(index: number, expand = false): Command {
  return (state: EditorState, dispatch): boolean => {
    if (dispatch) {
      const rect = selectedRect(state);
      const $pos = state.doc.resolve(rect.tableStart + rect.map.map[0]);
      const { selection } = state;

      // Keep the anchor where the selection started so that the rows between
      // it and the clicked row are all included.
      const anchorIndex = !(expand && selection instanceof CellSelection)
        ? index
        : selection instanceof RowSelection
          ? selection.anchorIndex
          : rect.map.findCell(selection.$anchorCell.pos - rect.tableStart).top;

      dispatch(
        state.tr.setSelection(RowSelection.fromIndex($pos, anchorIndex, index))
      );
      return true;
    }
    return false;
  };
}

/**
 * Select a column in the table.
 *
 * @param index The index of the column to select.
 * @param expand Whether to extend the existing selection to include every
 * column between its anchor and the given column.
 * @returns A command that selects the column.
 */
export function selectColumn(index: number, expand = false): Command {
  return (state, dispatch): boolean => {
    if (dispatch) {
      const rect = selectedRect(state);
      const $pos = state.doc.resolve(rect.tableStart + rect.map.map[0]);
      const { selection } = state;

      // Keep the anchor where the selection started so that the columns
      // between it and the clicked column are all included.
      const anchorIndex = !(expand && selection instanceof CellSelection)
        ? index
        : selection instanceof ColumnSelection
          ? selection.anchorIndex
          : rect.map.findCell(selection.$anchorCell.pos - rect.tableStart).left;

      dispatch(
        state.tr.setSelection(
          ColumnSelection.fromIndex($pos, anchorIndex, index)
        )
      );
      return true;
    }
    return false;
  };
}

export function selectTable(): Command {
  return (state, dispatch): boolean => {
    if (dispatch) {
      const rect = selectedRect(state);
      const map = rect.map.map;
      const $anchor = state.doc.resolve(rect.tableStart + map[0]);
      const $head = state.doc.resolve(rect.tableStart + map[map.length - 1]);
      const tableSelection = new CellSelection($anchor, $head);
      dispatch(state.tr.setSelection(tableSelection));
      return true;
    }
    return false;
  };
}

export function moveOutOfTable(direction: 1 | -1): Command {
  return (state, dispatch): boolean => {
    if (dispatch) {
      if (state.selection instanceof GapCursor) {
        return false;
      }
      if (!isInTable(state)) {
        return false;
      }

      // check if current cursor position is at the top or bottom of the table
      const rect = selectedRect(state);
      const topOfTable =
        rect.top === 0 && rect.bottom === 1 && direction === -1;
      const bottomOfTable =
        rect.top === rect.map.height - 1 &&
        rect.bottom === rect.map.height &&
        direction === 1;

      if (!topOfTable && !bottomOfTable) {
        return false;
      }

      const map = rect.map.map;
      const $start = state.doc.resolve(rect.tableStart + map[0] - 1);
      const $end = state.doc.resolve(rect.tableStart + map[map.length - 1] + 2);

      // @ts-expect-error findGapCursorFrom is a ProseMirror internal method.
      const $found = GapCursor.findGapCursorFrom(
        direction > 0 ? $end : $start,
        direction,
        true
      );

      if ($found) {
        dispatch(state.tr.setSelection(new GapCursor($found)));
        return true;
      }
    }
    return false;
  };
}

/**
 * A command that deletes the entire table if all cells are selected.
 *
 * @returns The command
 */
export function deleteTableIfSelected(): Command {
  return (state, dispatch): boolean => {
    if (isTableSelected(state)) {
      return deleteTable(state, dispatch);
    }
    return false;
  };
}

export function deleteCellSelection(
  state: EditorState,
  dispatch?: (tr: Transaction) => void
): boolean {
  const sel = state.selection;
  if (!(sel instanceof CellSelection)) {
    return false;
  }
  if (dispatch) {
    const tr = state.tr;
    const baseContent = tableNodeTypes(state.schema).cell.createAndFill()!
      .content;
    sel.forEachCell((cell, pos) => {
      if (!cell.content.eq(baseContent)) {
        tr.replace(
          tr.mapping.map(pos + 1),
          tr.mapping.map(pos + cell.nodeSize - 1),
          new Slice(baseContent, 0, 0)
        );
      }
    });
    if (tr.docChanged) {
      dispatch(tr);
      return true;
    }
  }
  return false;
}

/**
 * A command that splits the first merged cell found in the selection and
 * collapses the selection. Works with both single cell and multi-cell selections.
 *
 * @returns The command
 */
export function splitCellAndCollapse(): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const { selection } = state;

    // Handle CellSelection (including RowSelection and ColumnSelection which extend it)
    if (
      selection instanceof CellSelection ||
      selection instanceof RowSelection ||
      selection instanceof ColumnSelection
    ) {
      // Find the first merged cell in the selection
      let mergedCellPos: number | null = null;
      selection.forEachCell((cell, pos) => {
        if (
          mergedCellPos === null &&
          (cell.attrs.colspan > 1 || cell.attrs.rowspan > 1)
        ) {
          mergedCellPos = pos;
        }
      });

      // If no merged cell found, nothing to split
      if (mergedCellPos === null) {
        return false;
      }

      if (dispatch) {
        // Create a CellSelection for the merged cell and apply splitCell
        const $cell = state.doc.resolve(mergedCellPos);
        const cellSelection = new CellSelection($cell);
        const stateWithCellSelection = state.apply(
          state.tr.setSelection(cellSelection)
        );

        // Apply splitCell and collapse
        chainTransactions(splitCell, collapseSelection())(
          stateWithCellSelection,
          dispatch
        );
      }

      return true;
    }

    // Fallback to standard splitCell for non-cell selections
    return chainTransactions(splitCell, collapseSelection())(state, dispatch);
  };
}

/**
 * Helper function to add a row while copying alignment attributes from an existing row.
 *
 * @param tr The transaction
 * @param rect The table rect
 * @param index The index where to insert the row
 * @param copyFromRow The row index to copy alignment from (optional)
 * @param state The editor state
 * @returns The modified transaction
 */
function addRowWithAlignment(
  tr: Transaction,
  rect: TableRect,
  index: number,
  copyFromRow: number | undefined,
  state: EditorState
): Transaction {
  // Get alignment attributes from the source row BEFORE inserting the new row
  let sourceRowAlignments: (string | null)[] | undefined;

  if (
    copyFromRow !== undefined &&
    copyFromRow >= 0 &&
    copyFromRow < rect.map.height
  ) {
    const cellsInSourceRow = getCellsInRow(copyFromRow)(state);
    if (cellsInSourceRow) {
      sourceRowAlignments = cellsInSourceRow.map((pos) => {
        const node = tr.doc.nodeAt(pos);
        return node?.attrs.alignment || null;
      });
    }
  }

  // Now add the row using the standard prosemirror function
  const newTr = addRow(tr, rect, index);

  // Apply the copied alignments to the new row
  if (sourceRowAlignments) {
    const newState = state.apply(newTr);
    const cellsInNewRow = getCellsInRow(index)(newState);

    if (cellsInNewRow) {
      cellsInNewRow.forEach((newCellPos, colIndex) => {
        if (
          colIndex < sourceRowAlignments.length &&
          sourceRowAlignments[colIndex]
        ) {
          const newCellNode = newTr.doc.nodeAt(newCellPos);
          if (newCellNode) {
            const attrs = {
              ...newCellNode.attrs,
              alignment: sourceRowAlignments[colIndex],
            };
            newTr.setNodeMarkup(newCellPos, undefined, attrs);
          }
        }
      });
    }
  }

  return newTr;
}

/**
 * A command that merges selected cells and collapses the selection. Content
 * that is repeated across the selected cells is only kept once.
 *
 * @returns The command
 */
export function mergeCellsAndCollapse(): Command {
  return (state, dispatch, view) => {
    if (!canMergeCells(state)) {
      return false;
    }
    return chainTransactions(
      clearDuplicateCells(),
      mergeCells,
      collapseSelection()
    )(state, dispatch, view);
  };
}

/**
 * A command that empties every selected cell whose content matches an earlier
 * selected cell.
 *
 * @returns The command
 */
function clearDuplicateCells(): Command {
  return (state, dispatch) => {
    const { selection } = state;
    if (!(selection instanceof CellSelection)) {
      return false;
    }

    const emptyCell = tableNodeTypes(state.schema).cell.createAndFill();
    if (!emptyCell) {
      return false;
    }

    const { tr } = state;
    const seen: Node[] = [];
    selection.forEachCell((cell, pos) => {
      if (cell.content.eq(emptyCell.content)) {
        return;
      }
      if (!seen.some((other) => other.content.eq(cell.content))) {
        seen.push(cell);
        return;
      }
      tr.replace(
        tr.mapping.map(pos + 1),
        tr.mapping.map(pos + cell.nodeSize - 1),
        new Slice(emptyCell.content, 0, 0)
      );
    });

    if (tr.docChanged) {
      dispatch?.(tr);
    }
    return true;
  };
}

const updateCellBackground = (
  cell: Node,
  pos: number,
  attrs: Attrs,
  tr: Transaction
): Transaction => {
  const existingMarks = cell.attrs.marks ?? [];
  const backgroundMark = find(existingMarks, (m) => m.type === "background");
  const updatedMarks = !backgroundMark
    ? [...existingMarks, { type: "background", attrs }]
    : existingMarks.map((mark: NodeAttrMark) =>
        mark.type === "background"
          ? { ...mark, attrs: { ...mark.attrs, ...attrs } }
          : mark
      );
  return tr.setNodeAttribute(pos, "marks", updatedMarks);
};

const removeCellBackground = (
  cell: Node,
  pos: number,
  tr: Transaction
): Transaction => {
  const existingMarks = cell.attrs.marks ?? [];
  const updatedMarks = existingMarks.filter(
    (mark: NodeAttrMark) => mark.type !== "background"
  );
  return tr.setNodeAttribute(pos, "marks", updatedMarks);
};

export const toggleCellSelectionBackgroundAndCollapseSelection = ({
  color,
}: {
  color: string | null;
}) =>
  chainTransactions(
    toggleCellSelectionBackground({ color }),
    collapseSelection()
  );

export const toggleRowBackgroundAndCollapseSelection = ({
  color,
}: {
  color: string | null;
}) => chainTransactions(toggleRowBackground({ color }), collapseSelection());

export const toggleColumnBackgroundAndCollapseSelection = ({
  color,
}: {
  color: string | null;
}) => chainTransactions(toggleColumnBackground({ color }), collapseSelection());

export const toggleCellSelectionBackground =
  ({ color }: { color: string | null }): Command =>
  (state, dispatch) => {
    if (!(state.selection instanceof CellSelection)) {
      return false;
    }

    let tr = state.tr;
    state.selection.forEachCell((cell, pos) => {
      if (color === null) {
        tr = removeCellBackground(cell, pos, tr);
      } else {
        tr = updateCellBackground(cell, pos, { color }, tr);
      }
    });

    dispatch?.(tr);
    return true;
  };

/**
 * Set background color on all cells in a row.
 *
 * @param color The background color to set, or null to remove
 * @returns The command
 */
export function toggleRowBackground({
  color,
}: {
  color: string | null;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const rowIndex = getRowIndex(state);
    if (isUndefined(rowIndex)) {
      return false;
    }

    if (dispatch) {
      // Apply to every selected row so that coloring a span of rows – or a row
      // whose cell spans multiple rows – affects all of them, not just the first.
      const cells = getCellsInSelectedRows(state, rowIndex);
      let tr = state.tr;

      cells.forEach((pos) => {
        const node = state.doc.nodeAt(pos);
        if (!node) {
          return;
        }

        if (color === null) {
          tr = removeCellBackground(node, pos, tr);
        } else {
          tr = updateCellBackground(node, pos, { color }, tr);
        }
      });

      // It was noticed that the selection went to the last table cell of the
      // row after command execution.
      // Instead, we want to preserve the original row selection so that the color
      // picker can be prevented from closing.
      const rect = selectedRect(state);
      const $pos = tr.doc.resolve(rect.tableStart + rect.map.map[0]);
      tr.setSelection(RowSelection.fromIndex($pos, rowIndex));

      dispatch(tr);
    }
    return true;
  };
}

/**
 * Set background color on all cells in a column.
 *
 * @param color The background color to set, or null to remove
 * @returns The command
 */
export function toggleColumnBackground({
  color,
}: {
  color: string | null;
}): Command {
  return (state, dispatch) => {
    if (!isInTable(state)) {
      return false;
    }

    const colIndex = getColumnIndex(state);
    if (isUndefined(colIndex)) {
      return false;
    }

    if (dispatch) {
      const rect = selectedRect(state);
      // Apply to every selected column so that coloring a span of columns – or a
      // column whose header cell spans multiple columns – affects all of them,
      // not just the first.
      const cells = getCellsInSelectedColumns(state, colIndex);
      let tr = state.tr;

      cells.forEach((pos) => {
        const node = state.doc.nodeAt(pos);
        if (!node) {
          return;
        }

        if (color === null) {
          tr = removeCellBackground(node, pos, tr);
        } else {
          tr = updateCellBackground(node, pos, { color }, tr);
        }
      });

      restoreColumnSelection(tr, rect.tableStart, colIndex);
      dispatch(tr);
    }
    return true;
  };
}
