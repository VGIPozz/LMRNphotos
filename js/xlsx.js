/* Excel (.xlsx) checklist generator - writes SpreadsheetML directly, zipped with JSZip.
 *
 * Layout (phone-friendly, protected):
 *   # | Item | Crew [x] | Office [x] | N/A [x] | Notes
 * - Crew / Office / N/A are native Excel cell checkboxes (Excel 365, Excel for the web, Teams).
 *   Older Excel versions show TRUE / FALSE instead.
 * - Crew and Office progress bars; an item counts as complete when Office or N/A is ticked.
 * - Only site details, checkboxes and notes are editable; everything outside the checklist is hidden.
 */
(function () {
  "use strict";

  const GOLD = "8F734B", CHAR = "242424", MUTED = "6E6860", LIGHT = "8A847B";
  const INPUT = "FBF8F2", BAND = "F4EFE7", CHECK_BG = "FBF8F3", LINE = "D9D4CB";
  const FONT = "Arial";
  const COLS = ["A", "B", "C", "D", "E", "F"];
  const WIDTHS = [3.5, 34, 6, 6.5, 6, 21];
  const ITEM_UNITS = 46;   // approx. text width units per line in the Item column at 9pt

  const esc = (s) => String(s)
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;")
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, "");

  /* ---------- style registry (fonts / fills / borders / cell formats) ---------- */
  function Styles() {
    const fonts = [], fills = ['<fill><patternFill patternType="none"/></fill>', '<fill><patternFill patternType="gray125"/></fill>'];
    const borders = ["<border><left/><right/><top/><bottom/><diagonal/></border>"], xfs = [], index = new Map();
    const fontIdx = new Map(), fillIdx = new Map(), borderIdx = new Map();

    function addFont({ size = 9, bold = false, italic = false, color = CHAR }) {
      const k = [size, bold, italic, color].join("|");
      if (!fontIdx.has(k)) {
        fontIdx.set(k, fonts.length);
        fonts.push(`<font>${bold ? "<b/>" : ""}${italic ? "<i/>" : ""}<sz val="${size}"/><color rgb="FF${color}"/><name val="${FONT}"/><family val="2"/></font>`);
      }
      return fontIdx.get(k);
    }
    function addFill(bg) {
      if (!bg) return 0;
      if (!fillIdx.has(bg)) {
        fillIdx.set(bg, fills.length);
        fills.push(`<fill><patternFill patternType="solid"><fgColor rgb="FF${bg}"/><bgColor indexed="64"/></patternFill></fill>`);
      }
      return fillIdx.get(bg);
    }
    function addBorder(kind) {
      if (!kind) return 0;
      if (!borderIdx.has(kind)) {
        borderIdx.set(kind, borders.length);
        const s = `style="thin"><color rgb="FF${LINE}"/`;
        borders.push(kind === "box"
          ? `<border><left ${s}></left><right ${s}></right><top ${s}></top><bottom ${s}></bottom><diagonal/></border>`
          : `<border><left/><right/><top/><bottom ${s}></bottom><diagonal/></border>`);
      }
      return borderIdx.get(kind);
    }
    addFont({});  // default font = index 0
    xfs.push('<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>');

    // opts: size,bold,italic,color,bg,border('box'|'bottom'),h,v,wrap,unlocked,numFmt,checkbox
    function xf(o = {}) {
      const key = JSON.stringify(o);
      if (index.has(key)) return index.get(key);
      const font = addFont(o), fill = addFill(o.bg), border = addBorder(o.border), numFmt = o.numFmt || 0;
      const align = `<alignment horizontal="${o.h || "left"}" vertical="${o.v || "center"}"${o.wrap ? ' wrapText="1"' : ""}/>`;
      const prot = o.unlocked ? '<protection locked="0"/>' : "";
      const ext = o.checkbox
        ? '<extLst><ext uri="{C7286773-470A-42A8-94C5-96B5CB345126}" xmlns:xfpb="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag"><xfpb:xfComplement i="0"/></ext></extLst>'
        : "";
      const attrs = `numFmtId="${numFmt}" fontId="${font}" fillId="${fill}" borderId="${border}" xfId="0"` +
        ` applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"${numFmt ? ' applyNumberFormat="1"' : ""}${o.unlocked ? ' applyProtection="1"' : ""}`;
      xfs.push(`<xf ${attrs}>${align}${prot}${ext}</xf>`);
      index.set(key, xfs.length - 1);
      return xfs.length - 1;
    }

    const dxfs = [];
    function dxf(fontColor, bg) {
      dxfs.push(`<dxf>${fontColor ? `<font><color rgb="FF${fontColor}"/></font>` : ""}<fill><patternFill patternType="solid"><bgColor rgb="FF${bg}"/></patternFill></fill></dxf>`);
      return dxfs.length - 1;
    }

    function xml() {
      return '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
        '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
        `<fonts count="${fonts.length}">${fonts.join("")}</fonts>` +
        `<fills count="${fills.length}">${fills.join("")}</fills>` +
        `<borders count="${borders.length}">${borders.join("")}</borders>` +
        '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
        `<cellXfs count="${xfs.length}">${xfs.join("")}</cellXfs>` +
        '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
        `<dxfs count="${dxfs.length}">${dxfs.join("")}</dxfs>` +
        '<tableStyles count="0" defaultTableStyle="TableStyleMedium9" defaultPivotStyle="PivotStyleLight16"/>' +
        "</styleSheet>";
    }
    return { xf, dxf, xml };
  }

  /* ---------- helpers ---------- */
  function textUnits(s) {
    let u = 0;
    for (const ch of s) u += /[A-Z0-9#&@%MW]/.test(ch) ? 1.2 : ch === " " ? 0.55 : 1;
    return u;
  }
  function wrapLines(text, cap) {
    let lines = 0;
    for (const para of String(text).split("\n")) {
      let cur = 0, n = 1;
      for (const w of para.split(/\s+/).filter(Boolean)) {
        const wu = textUnits(w), add = cur ? 0.55 + wu : wu;
        if (cur && cur + add > cap) { n++; cur = wu; } else cur += add;
      }
      lines += n;
    }
    return Math.max(lines, 1);
  }

  /* ---------- build ---------- */
  async function build({ info, selections, sections }) {
    if (!window.JSZip) throw new Error("JSZip not loaded");
    const st = Styles();
    const rows = new Map();          // row -> Map(col -> cellXml)
    const heights = new Map();
    const merges = [];
    const cf = [];
    let cfPriority = 1;

    const setCell = (ref, xml) => {
      const m = /^([A-Z]+)(\d+)$/.exec(ref);
      const r = +m[2];
      if (!rows.has(r)) rows.set(r, new Map());
      rows.get(r).set(m[1], xml);
    };
    const str = (ref, text, o) => setCell(ref, `<c r="${ref}" s="${st.xf(o)}" t="inlineStr"><is><t xml:space="preserve">${esc(text)}</t></is></c>`);
    const num = (ref, n, o) => setCell(ref, `<c r="${ref}" s="${st.xf(o)}"><v>${n}</v></c>`);
    const bool = (ref, o) => setCell(ref, `<c r="${ref}" s="${st.xf(o)}" t="b"><v>0</v></c>`);
    const fml = (ref, f, o, type) => setCell(ref, `<c r="${ref}" s="${st.xf(o)}"${type === "str" ? ' t="str"' : ""}><f>${esc(f)}</f></c>`);
    const blank = (ref, o) => setCell(ref, `<c r="${ref}" s="${st.xf(o)}"/>`);
    const merge = (rng) => merges.push(rng);
    // style every cell of a range (so merged areas get borders/fills)
    const fillRange = (r, c1, c2, o) => {
      for (let i = COLS.indexOf(c1); i <= COLS.indexOf(c2); i++) {
        const ref = COLS[i] + r;
        if (!rows.get(r) || !rows.get(r).has(COLS[i])) blank(ref, o);
      }
    };

    const total = sections.reduce((n, s) => n + s.items.length, 0);

    /* Row 1 - title */
    str("A1", "Site Photo Checklist", { size: 13, bold: true, color: "FFFFFF", bg: CHAR });
    fillRange(1, "B", "F", { bg: CHAR });
    merge("A1:F1"); heights.set(1, 22);

    /* Rows 2-3 - site details */
    const lab = { size: 7, bold: true, color: MUTED, v: "bottom" };
    const val = { size: 10, bg: INPUT, border: "box", unlocked: true };
    str("A2", "SITE NAME", lab); merge("A2:B2");
    str("C2", "SITE ID / JOB #", lab); merge("C2:E2");
    str("F2", "DATE", lab);
    str("A3", info.site || "", val); fillRange(3, "B", "B", val); merge("A3:B3");
    str("C3", info.siteId || "", val); fillRange(3, "D", "E", val); merge("C3:E3");
    str("F3", info.date || "", val);
    heights.set(2, 13); heights.set(3, 18);

    /* Row 6 - configuration summary */
    const cfg = selections.map((s) => `${s.category}: ${s.values.length ? s.values.join(", ") : "None"}`).join("   ·   ");
    str("A6", cfg, { size: 8, color: MUTED, wrap: true, v: "top" });
    merge("A6:F6");
    heights.set(6, 11.5 * wrapLines(cfg, 96) + 3);

    /* Row 7 - table header */
    const HDR = 7;
    ["#", "Item", "Crew", "Office", "N/A", "Notes"].forEach((t, i) =>
      str(COLS[i] + HDR, t, { size: 8, bold: true, color: "FFFFFF", bg: CHAR, h: i === 1 || i === 5 ? "left" : "center" }));
    heights.set(HDR, 16);

    /* Items */
    const completeF = (d, e) => `SUMPRODUCT(--(((${d}=TRUE)+(${e}=TRUE))>0))`;
    let r = HDR + 1;
    const first = r + 1;
    const boxed = (o) => Object.assign({ border: "box" }, o);
    for (const sec of sections) {
      const start = r + 1, end = r + sec.items.length;
      str(`A${r}`, sec.title, { size: 10, bold: true, color: GOLD, bg: BAND });
      fillRange(r, "B", "C", { bg: BAND }); merge(`A${r}:C${r}`);
      fml(`D${r}`, `${completeF(`D${start}:D${end}`, `E${start}:E${end}`)}&" of ${sec.items.length} reviewed"`,
        { size: 8, color: MUTED, bg: BAND, h: "right" }, "str");
      fillRange(r, "E", "F", { bg: BAND }); merge(`D${r}:F${r}`);
      heights.set(r, 17);
      r++;
      sec.items.forEach((it, i) => {
        num(`A${r}`, i + 1, boxed({ size: 8, color: LIGHT, h: "center" }));
        str(`B${r}`, it, boxed({ size: 9, wrap: true }));
        for (const c of ["C", "D", "E"]) bool(c + r, boxed({ size: 16, h: "center", bg: CHECK_BG, unlocked: true, checkbox: true }));
        blank(`F${r}`, boxed({ size: 8, bg: INPUT, wrap: true, unlocked: true }));
        heights.set(r, Math.max(22, 11.5 * wrapLines(it, ITEM_UNITS) + 4));
        r++;
      });
    }
    const last = r - 1;

    /* General notes */
    r++;
    heights.set(r - 1, 15);
    str(`A${r}`, "GENERAL NOTES", { size: 7, bold: true, color: GOLD });
    heights.set(r, 15);
    r++;
    const notesO = { size: 9, bg: INPUT, wrap: true, v: "top", border: "box", unlocked: true };
    for (let rr = r; rr <= r + 2; rr++) { fillRange(rr, "A", "F", notesO); heights.set(rr, 15); }
    merge(`A${r}:F${r + 2}`);
    const endRow = r + 2;

    /* Rows 4-5 - Crew / Office progress bars */
    const rng = (c) => `$${c}$${first}:$${c}$${last}`;
    const naF = `COUNTIF(${rng("E")},TRUE)`;
    [[4, "Crew", rng("C"), "taken", "C9AB7E"], [5, "Office", rng("D"), "reviewed", "9DBF8A"]].forEach(([row, label, col, verb, colr]) => {
      fml(`A${row}`, `"${label}:  "&COUNTIF(${col},TRUE)&" of ${total} ${verb}"&IF(${naF}>0,"  ·  "&${naF}&" N/A","")`,
        { size: 9, bold: true }, "str");
      merge(`A${row}:E${row}`);
      fml(`F${row}`, `${completeF(col, rng("E"))}/${total}`, { size: 9, bold: true, h: "center", border: "box", numFmt: 9 });
      cf.push(`<conditionalFormatting sqref="F${row}"><cfRule type="dataBar" priority="${cfPriority++}"><dataBar>` +
        `<cfvo type="num" val="0"/><cfvo type="num" val="1"/><color rgb="FF${colr}"/></dataBar></cfRule></conditionalFormatting>`);
      heights.set(row, 16);
    });

    /* Row colours: Office = green, N/A = grey, Crew only = light gold */
    const dOffice = st.dxf("2F5A22", "E6F0E0"), dNA = st.dxf(LIGHT, "EDEBE8"), dCrew = st.dxf(null, "F6EBD3");
    const area = `A${first}:F${last}`;
    cf.push(`<conditionalFormatting sqref="${area}">` +
      `<cfRule type="expression" dxfId="${dOffice}" priority="${cfPriority++}" stopIfTrue="1"><formula>$D${first}=TRUE</formula></cfRule>` +
      `<cfRule type="expression" dxfId="${dNA}" priority="${cfPriority++}" stopIfTrue="1"><formula>$E${first}=TRUE</formula></cfRule>` +
      `<cfRule type="expression" dxfId="${dCrew}" priority="${cfPriority++}" stopIfTrue="1"><formula>$C${first}=TRUE</formula></cfRule>` +
      "</conditionalFormatting>");

    /* ---------- sheet XML ---------- */
    const rowXml = [];
    for (let rr = 1; rr <= endRow; rr++) {
      const ht = heights.get(rr) || 15;
      const cells = rows.get(rr);
      const body = cells ? COLS.filter((c) => cells.has(c)).map((c) => cells.get(c)).join("") : "";
      rowXml.push(`<row r="${rr}" ht="${ht.toFixed(1)}" customHeight="1">${body}</row>`);
    }
    const sheet = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<sheetPr><pageSetUpPr fitToPage="1"/></sheetPr>' +
      `<dimension ref="A1:F${endRow}"/>` +
      '<sheetViews><sheetView tabSelected="1" showGridLines="0" showRowColHeaders="0" zoomScale="100" zoomScaleNormal="100" workbookViewId="0"><selection activeCell="A3" sqref="A3:B3"/></sheetView></sheetViews>' +
      '<sheetFormatPr defaultRowHeight="15" customHeight="1" zeroHeight="1"/>' +
      "<cols>" + WIDTHS.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join("") +
      '<col min="7" max="16384" width="9" hidden="1" customWidth="1"/></cols>' +
      `<sheetData>${rowXml.join("")}</sheetData>` +
      '<sheetProtection sheet="1" objects="0" scenarios="0" selectLockedCells="0" selectUnlockedCells="0" formatCells="1" formatColumns="1" formatRows="1"/>' +
      `<mergeCells count="${merges.length}">${merges.map((m) => `<mergeCell ref="${m}"/>`).join("")}</mergeCells>` +
      cf.join("") +
      '<printOptions horizontalCentered="1"/>' +
      '<pageMargins left="0.4" right="0.4" top="0.6" bottom="0.6" header="0.3" footer="0.3"/>' +
      '<pageSetup orientation="portrait" fitToWidth="1" fitToHeight="0"/>' +
      "<headerFooter><oddFooter>&amp;L&amp;8Site Photo Checklist&amp;R&amp;8Page &amp;P of &amp;N</oddFooter></headerFooter>" +
      "</worksheet>";

    const workbook = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
      '<bookViews><workbookView showSheetTabs="0" activeTab="0"/></bookViews>' +
      '<sheets><sheet name="Checklist" sheetId="1" r:id="rId1"/></sheets>' +
      `<definedNames><definedName name="_xlnm.Print_Titles" localSheetId="0">Checklist!$${HDR}:$${HDR}</definedName></definedNames>` +
      '<calcPr calcId="191029" fullCalcOnLoad="1"/>' +
      "</workbook>";

    const contentTypes = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
      '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
      '<Default Extension="xml" ContentType="application/xml"/>' +
      '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
      '<Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>' +
      '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
      '<Override PartName="/xl/featurePropertyBag/featurePropertyBag.xml" ContentType="application/vnd.ms-excel.featurepropertybag+xml"/>' +
      '<Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>' +
      '<Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>' +
      "</Types>";

    const rootRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>' +
      "</Relationships>";

    const wbRels = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/>' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
      '<Relationship Id="rId3" Type="http://schemas.microsoft.com/office/2022/11/relationships/FeaturePropertyBag" Target="featurePropertyBag/featurePropertyBag.xml"/>' +
      "</Relationships>";

    const fpb = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<FeaturePropertyBags xmlns="http://schemas.microsoft.com/office/spreadsheetml/2022/featurepropertybag">' +
      '<bag type="Checkbox"/><bag type="XFControls"><bagId k="CellControl">0</bagId></bag>' +
      '<bag type="XFComplement"><bagId k="XFControls">1</bagId></bag>' +
      '<bag type="XFComplements" extRef="XFComplementsMapperExtRef"><a k="MappedFeaturePropertyBags"><bagId>2</bagId></a></bag>' +
      "</FeaturePropertyBags>";

    const now = new Date().toISOString().replace(/\.\d+Z$/, "Z");
    const title = "Site Photo Checklist" + (info.siteId ? " - " + info.siteId : "");
    const core = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">' +
      `<dc:title>${esc(title)}</dc:title><dc:creator>Site Photo Checklist Builder</dc:creator>` +
      `<dcterms:created xsi:type="dcterms:W3CDTF">${now}</dcterms:created><dcterms:modified xsi:type="dcterms:W3CDTF">${now}</dcterms:modified>` +
      "</cp:coreProperties>";
    const app = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>\n' +
      '<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties"><Application>Microsoft Excel</Application></Properties>';

    const zip = new window.JSZip();
    const add = (name, data) => zip.file(name, data, { createFolders: false });
    add("[Content_Types].xml", contentTypes);
    add("_rels/.rels", rootRels);
    add("docProps/core.xml", core);
    add("docProps/app.xml", app);
    add("xl/workbook.xml", workbook);
    add("xl/_rels/workbook.xml.rels", wbRels);
    add("xl/worksheets/sheet1.xml", sheet);
    add("xl/styles.xml", st.xml());
    add("xl/featurePropertyBag/featurePropertyBag.xml", fpb);
    return zip.generateAsync({ type: "uint8array", compression: "DEFLATE" });
  }

  window.ChecklistXLSX = { build };
})();
