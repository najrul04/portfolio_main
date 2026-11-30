// Minimal RFC 4180 CSV parser (no dependency).
// WHY character by character: LinkedIn's ShareCommentary holds literal
// newlines inside quoted fields, so splitting on lines would break rows.
// Handles: quoted fields, "" escapes, CRLF / LF / bare CR row endings (inside
// quotes they are normalized to \n), a leading UTF-8 BOM, and a missing final
// newline. Fully empty rows are dropped.
export const parseCsv = (input: string): string[][] => {
   const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
   const rows: string[][] = [];
   let row: string[] = [];
   let field = '';
   let inQuotes = false;
   let i = 0;

   const endField = () => {
      row.push(field);
      field = '';
   };
   const endRow = () => {
      endField();
      if (row.some((cell) => cell !== '')) rows.push(row);
      row = [];
   };

   while (i < text.length) {
      const ch = text[i];
      if (inQuotes) {
         if (ch === '"') {
            if (text[i + 1] === '"') {
               field += '"';
               i += 2;
               continue;
            }
            inQuotes = false;
            i += 1;
            continue;
         }
         if (ch === '\r') {
            field += '\n';
            i += text[i + 1] === '\n' ? 2 : 1;
            continue;
         }
         field += ch;
         i += 1;
         continue;
      }

      if (ch === '"') {
         // WHY only a quote at field start opens quoting: a stray quote in the
         // middle of an unquoted field is kept literally (lenient, like Excel).
         if (field === '') inQuotes = true;
         else field += ch;
         i += 1;
      } else if (ch === ',') {
         endField();
         i += 1;
      } else if (ch === '\r' || ch === '\n') {
         endRow();
         i += ch === '\r' && text[i + 1] === '\n' ? 2 : 1;
      } else {
         field += ch;
         i += 1;
      }
   }
   // Last row without a trailing newline (or an unterminated quote: keep what we have).
   if (field !== '' || row.length > 0) endRow();
   return rows;
};

// Turns parsed rows into objects keyed by lower-cased, trimmed header names.
// WHY lower-case keys: export versions differ in header casing and column
// order, so callers look columns up by name, never by position.
export const csvToRecords = (rows: string[][]): Record<string, string>[] => {
   if (rows.length === 0) return [];
   const headers = rows[0].map((h) => h.trim().toLowerCase());
   return rows.slice(1).map((cells) => {
      const record: Record<string, string> = {};
      headers.forEach((h, idx) => {
         if (h) record[h] = cells[idx] ?? '';
      });
      return record;
   });
};
