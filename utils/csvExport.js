// Escape a CSV cell safely
const escapeCSVCell = (value) => {
  if (value === null || value === undefined) {
    return '""';
  }

  let cell = String(value);

  // Prevent spreadsheet formula injection
  if (/^[\s]*[=+\-@]/.test(cell)) {
    cell = `'${cell}`;
  }

  // Escape double quotes
  cell = cell.replace(/"/g, '""');

  // Wrap every cell in double quotes
  return `"${cell}"`;
};

// Convert rows into CSV content
const convertToCSV = (rows, columns) => {
  if (!Array.isArray(rows) || !Array.isArray(columns)) {
    throw new Error("Rows and columns must be arrays");
  }

  if (columns.length === 0) {
    throw new Error("At least one CSV column is required");
  }

  const headers = columns.map((column) =>
    escapeCSVCell(column.label)
  );

  const csvRows = rows.map((row) =>
    columns.map((column) => {
      const value =
        typeof column.value === "function"
          ? column.value(row)
          : row[column.value];

      return escapeCSVCell(value);
    }).join(",")
  );

  return [
    headers.join(","),
    ...csvRows
  ].join("\r\n");
};

// Send CSV as downloadable response
const sendCSV = (res, rows, columns, filename) => {
  const csvContent = convertToCSV(rows, columns);

  res.setHeader(
    "Content-Type",
    "text/csv; charset=utf-8"
  );

  res.setHeader(
    "Content-Disposition",
    `attachment; filename="${filename}"`
  );

  res.setHeader(
    "Cache-Control",
    "private, no-store"
  );

  // UTF-8 BOM helps spreadsheet applications read text correctly
  return res.status(200).send(
    "\uFEFF" + csvContent
  );
};

module.exports = {
  escapeCSVCell,
  convertToCSV,
  sendCSV
};