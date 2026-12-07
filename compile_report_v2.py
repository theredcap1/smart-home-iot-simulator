"""Compile Smart_Home_Plus_Plus_Report_v2.tex to PDF using ReportLab.

No LaTeX distribution is required: this script understands the small subset
of LaTeX used by the report (chapters, sections, tables, figures, verbatim,
lists, paragraph headings and inline emphasis/monospace).
"""
from pathlib import Path
import re
import html

from reportlab.lib import colors
from reportlab.lib.enums import TA_CENTER, TA_JUSTIFY, TA_LEFT
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import cm
from reportlab.platypus import (
    BaseDocTemplate, Frame, PageTemplate, Paragraph, Spacer, Image, Table,
    TableStyle, PageBreak, ListFlowable, ListItem, KeepTogether,
)

ROOT = Path(__file__).parent
TEX = ROOT / "Smart_Home_Plus_Plus_Report_v2.tex"
OUT = ROOT / "Smart_Home_Plus_Plus_Report_v2.pdf"
TMP = ROOT / "Smart_Home_Plus_Plus_Report_v2.compiled.pdf"

styles = getSampleStyleSheet()
S = {
    "chapter": ParagraphStyle("chapter", parent=styles["Heading1"], fontSize=20, leading=25,
                              spaceBefore=16, spaceAfter=14, textColor=colors.black),
    "section": ParagraphStyle("section", parent=styles["Heading2"], fontSize=14, leading=18,
                              spaceBefore=12, spaceAfter=7, textColor=colors.black),
    "subsection": ParagraphStyle("subsection", parent=styles["Heading3"], fontName="Helvetica-Bold", fontSize=11.5, leading=15,
                                 spaceBefore=9, spaceAfter=5, textColor=colors.black),
    "para": ParagraphStyle("para", parent=styles["BodyText"], fontSize=10, leading=14.2,
                           alignment=TA_JUSTIFY, spaceAfter=7),
    "small": ParagraphStyle("small", parent=styles["BodyText"], fontSize=8.6, leading=11.5,
                            alignment=TA_LEFT, spaceAfter=3),
    "caption": ParagraphStyle("caption", parent=styles["Normal"], fontSize=8.6, leading=11,
                              alignment=TA_CENTER, spaceBefore=4, spaceAfter=10,
                              textColor=colors.black),
    "code": ParagraphStyle("code", parent=styles["Normal"], fontName="Courier", fontSize=7.6,
                           leading=9.6, leftIndent=8, spaceBefore=4, spaceAfter=10,
                           backColor=colors.white, borderPadding=5),
    "titlebig": ParagraphStyle("titlebig", fontSize=28, leading=33, alignment=TA_CENTER,
                               fontName="Helvetica-Bold", spaceAfter=10),
    "titlemid": ParagraphStyle("titlemid", fontSize=14, leading=19, alignment=TA_CENTER, spaceAfter=8),
    "toc1": ParagraphStyle("toc1", fontName="Helvetica-Bold", fontSize=10.5, leading=15,
                           spaceBefore=6),
    "toc2": ParagraphStyle("toc2", fontSize=9.6, leading=13.4, leftIndent=16),
    "toc3": ParagraphStyle("toc3", fontSize=9, leading=12.5, leftIndent=32),
    "author": ParagraphStyle("author", fontSize=11.5, leading=16, alignment=TA_LEFT,
                             leftIndent=2.0 * cm, spaceAfter=2),
}

REF = {
    "sec:troubleshooting": "2.3.1",
    "fig:cisco": "2.2",
    "fig:dashcontrols": "4.3",
    "tab:blynk": "4.1",
    "ch:intro": "1",
    "ch:hardware": "2",
    "ch:simulation": "3",
    "ch:controls": "4",
    "ch:storage": "5",
    "ch:security": "6",
    "ch:google": "7",
    "ch:monitoring": "8",
}


def inline(text):
    """Convert inline LaTeX markup to ReportLab paragraph markup."""
    text = text.strip()
    text = re.sub(r"``([^']*)''", r'"\1"', text)
    text = text.replace("\\&", "__AMP__")
    text = html.escape(text, quote=False)
    text = text.replace("__AMP__", "&amp;")
    text = text.replace("---", "--")
    text = text.replace("$^\circ$", " degC").replace("$\rightarrow$", "->")
    text = re.sub(r"\\texttt\{([^{}]*)\}", r'<font face="Courier" size="8.8">\1</font>', text)
    text = re.sub(r"\\textbf\{([^{}]*)\}", r"<b>\1</b>", text)
    text = re.sub(r"\\emph\{([^{}]*)\}", r"<i>\1</i>", text)
    text = re.sub(r"\\url\{([^{}]*)\}", r"\1", text)
    text = re.sub(r"\\ref\{([^{}]*)\}",
                  lambda m: REF.get(m.group(1), m.group(1)), text)
    text = re.sub(r"\\paragraph\{([^{}]*)\}", r"<b>\1</b> ", text)
    text = re.sub(r"\\label\{[^{}]*\}", "", text)
    text = text.replace("\\%", "%")
    text = text.replace("\\_", "_").replace("\\#", "#").replace("\\$", "$")
    text = text.replace("\\,", " ").replace("\\ ", " ").replace("~", " ")
    text = re.sub(r"\\[a-zA-Z]+", "", text)
    text = text.replace("{", "").replace("}", "")
    return text.strip()


def grab_brace(s, start):
    """Return (content, index_after) for the first {...} at or after start."""
    i = s.find("{", start)
    if i < 0:
        return "", start
    depth = 0
    for j in range(i, len(s)):
        if s[j] == "{":
            depth += 1
        elif s[j] == "}":
            depth -= 1
            if depth == 0:
                return s[i + 1:j], j + 1
    return s[i + 1:], len(s)


class Doc(BaseDocTemplate):
    def __init__(self, filename, **kw):
        super().__init__(filename, **kw)
        frame = Frame(self.leftMargin, self.bottomMargin,
                      self.width, self.height, id="body")
        self.addPageTemplates([PageTemplate(id="main", frames=[frame], onPage=self.decorate)])
        self.toc_entries = []

    def decorate(self, canvas, doc):
        canvas.saveState()
        canvas.setFont("Helvetica", 8)
        canvas.setFillColor(colors.black)
        canvas.drawString(2.0 * cm, A4[1] - 1.25 * cm,
                          "AccioCloud - SDSI Smart Home++ - Final Report")
        if doc.page == 1:
            canvas.drawCentredString(A4[0] / 2, 1.0 * cm, "December 2026")
        else:
            canvas.drawCentredString(A4[0] / 2, 1.15 * cm, str(doc.page))
        canvas.restoreState()

    def afterFlowable(self, flowable):
        level = getattr(flowable, "toc_level", None)
        if level and getattr(flowable, "toc_text", "") != "Contents":
            entry = (level, getattr(flowable, "toc_text", ""), self.page)
            self.toc_entries.append(entry)
            self.notify("TOCEntry", entry)


class TocFlowable(Paragraph):
    pass


def heading(text, level):
    st = {1: "chapter", 2: "section", 3: "subsection"}[level]
    p = Paragraph(text, S[st])
    p.toc_level = level
    p.toc_text = re.sub(r"<[^>]+>", "", text)
    return p


def parse_table(block):
    lines = [l.strip() for l in block.splitlines() if l.strip()]
    spec = ""
    for l in lines:
        m = re.search(r"\\begin\{tabularx\}\{[^}]*\}\{([^}]*)\}", l)
        if m:
            spec = m.group(1)
            break
    ncols = len(re.findall(r"[lcrX]", spec)) or 2
    caption = ""
    m = re.search(r"\\caption\{([^{}]*)\}", block)
    if m:
        caption = m.group(1)
    raw_rows = []
    in_tab = False
    for l in lines:
        if "\\begin{tabularx}" in l:
            in_tab = True
            continue
        if "\\end{tabularx}" in l:
            in_tab = False
            continue
        if not in_tab:
            continue
        if l.startswith("\\toprule") or l.startswith("\\midrule") or l.startswith("\\bottomrule"):
            continue
        if l.startswith("\\begin{") or l.startswith("\\end{"):
            continue
        parts = l.split("&")
        if len(parts) == ncols:
            raw_rows.append(parts)
    data = []
    for row in raw_rows:
        cells = []
        for cell in row:
            cell = cell.strip().rstrip("\\\\").strip()
            mimg = re.search(r"\\includegraphics\[[^\]]*\]\{([^}]+)\}", cell)
            if mimg:
                path = ROOT / mimg.group(1)
                if path.exists():
                    img = Image(str(path))
                    img.drawWidth = 1.7 * cm
                    img.drawHeight = img.imageHeight * img.drawWidth / img.imageWidth
                    cells.append(img)
                    continue
            cell = re.sub(r"\\includegraphics\[[^\]]*\]\{[^}]+\}", "", cell)
            cells.append(Paragraph(inline(cell), S["small"]))
        data.append(cells)
    if not data:
        return []
    avail = A4[0] - 4.4 * cm
    if ncols >= 3 and "includegraphics" in block:
        widths = [1.9 * cm] + [(avail - 1.9 * cm) / (ncols - 1)] * (ncols - 1)
    else:
        widths = [avail / ncols] * ncols
    t = Table(data, colWidths=widths, repeatRows=1)
    t.setStyle(TableStyle([
        ("BACKGROUND", (0, 0), (-1, 0), colors.white),
        ("LINEBELOW", (0, 0), (-1, 0), 0.8, colors.black),
        ("LINEBELOW", (0, -1), (-1, -1), 0.5, colors.black),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 5),
        ("RIGHTPADDING", (0, 0), (-1, -1), 5),
        ("TOPPADDING", (0, 0), (-1, -1), 4),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 4),
        ("ROWBACKGROUNDS", (0, 1), (-1, -1), [colors.white, colors.white]),
    ]))
    out = [t]
    if caption:
        out.append(Paragraph("<b>" + inline(caption) + "</b>", S["caption"]))
    return out


def parse_figure(block):
    paths = re.findall(r"\\includegraphics\[[^\]]*\]\{([^}]+)\}", block)
    caption = ""
    m = re.search(r"\\caption\{([^{}]*)\}", block)
    if m:
        caption = m.group(1)
    labels = []
    seg = block.split("\\end{tabular}")[0].replace("\n", " ")
    lm = re.search(r"\(([a-z])\)\s*(.+)", seg)
    if lm:
        labels = [re.sub(r"^\([a-z]\)\s*", "", part.strip())
                  for part in lm.group(2).split("&")]
    flows = []
    images = []
    for rel in paths:
        p = ROOT / rel
        if not p.exists():
            continue
        img = Image(str(p))
        maxw = A4[0] - 4.4 * cm
        if img.imageWidth > maxw:
            img.drawWidth = maxw
            img.drawHeight = img.imageHeight * maxw / img.imageWidth
        images.append(img)
    if len(images) > 1 and labels:
        row1, row2 = [], []
        for i, img in enumerate(images):
            img.drawWidth = min(img.drawWidth, (A4[0] - 5 * cm) / len(images))
            img.drawHeight = img.imageHeight * img.drawWidth / img.imageWidth
            row1.append(img)
            lab = labels[i] if i < len(labels) else ""
            row2.append(Paragraph(inline(lab), S["caption"]))
        t = Table([row1, row2], colWidths=[(A4[0] - 4.4 * cm) / len(images)] * len(images))
        t.setStyle(TableStyle([("ALIGN", (0, 0), (-1, -1), "CENTER"),
                               ("VALIGN", (0, 0), (-1, 0), "MIDDLE")]))
        flows.append(t)
    elif images:
        flows.append(images[0])
    if caption:
        flows.append(Paragraph("<b>" + inline(caption) + "</b>", S["caption"]))
    return flows


def build_story(tex):
    body = tex.split("\\begin{document}", 1)[1].split("\\end{document}", 1)[0]
    lines = body.splitlines()
    story = []
    chapter_count = [0]
    i = 0
    pending = []

    def flush():
        nonlocal pending
        if pending:
            txt = " ".join(x.strip() for x in pending if x.strip())
            if txt:
                story.append(Paragraph(inline(txt), S["para"]))
            pending = []

    while i < len(lines):
        line = lines[i].rstrip()
        s = line.strip()
        if not s:
            flush(); i += 1; continue

        if s.startswith("\\chapter{"):
            flush()
            chapter_count[0] += 1
            if chapter_count[0] > 1:
                story.append(PageBreak())
            story.append(heading(grab_brace(s, 0)[0], 1)); i += 1; continue
        if s.startswith("\\section{"):
            flush(); story.append(heading(grab_brace(s, 0)[0], 2)); i += 1; continue
        if s.startswith("\\subsection{"):
            flush(); story.append(heading(grab_brace(s, 0)[0], 3)); i += 1; continue
        if s.startswith("\\paragraph{"):
            flush()
            title, _ = grab_brace(s, 0)
            story.append(Paragraph("<b>" + inline(title) + "</b> ", S["para"]))
            i += 1; continue

        if s.startswith("\\begin{titlepage}"):
            flush()
            _, i = take_env(lines, i, "titlepage")
            story.append(Spacer(1, 1.6 * cm))
            story.append(Paragraph("SDSI - Cloud &amp; IoT Mini-Project", S["titlemid"]))
            story.append(Spacer(1, 1.4 * cm))
            story.append(Paragraph("Smart Home++", S["titlebig"]))
            story.append(Paragraph("The house of tomorrow", S["titlemid"]))
            story.append(Spacer(1, 1.0 * cm))
            story.append(Paragraph("Final Project Report", S["titlemid"]))
            story.append(Spacer(1, 1.2 * cm))
            for t in ["Group: AccioCloud", "Speciality: SDSI",
                      "Module: Cloud and Internet of Things"]:
                story.append(Paragraph(t, S["titlemid"]))
            story.append(Spacer(1, 1.0 * cm))
            story.append(Paragraph("Prepared by", S["author"]))
            for name in ["Magra Houssem Eddine", "Boulakroune Nada", "Lebad Brahim Redouane"]:
                story.append(Paragraph(name, S["author"]))
            story.append(PageBreak())
            continue

        if s.startswith("\\tableofcontents"):
            flush()
            story.append(heading("Contents", 2))
            marker = Spacer(1, 9.2 * cm)
            marker._is_toc_marker = True          # replaced by make_toc_flowables()
            story.append(marker)
            i += 1; continue

        if s.startswith("\\begin{figure}"):
            flush()
            block, i = take_env(lines, i, "figure")
            story.extend(parse_figure(block)); continue
        if s.startswith("\\begin{table}"):
            flush()
            block, i = take_env(lines, i, "table")
            story.extend(parse_table(block)); continue
        if s.startswith("\\begin{verbatim}"):
            flush()
            block, i = take_env(lines, i, "verbatim")
            code = html.escape(block).replace("\n", "<br/>")
            story.append(Paragraph(code, S["code"])); continue
        if s.startswith("\\begin{itemize}") or s.startswith("\\begin{enumerate}"):
            flush()
            kind = "itemize" if "itemize" in s else "enumerate"
            block, i = take_env(lines, i, kind)
            items = []
            cur = []
            for bl in block.splitlines():
                if bl.strip().startswith("\\item"):
                    if cur:
                        items.append(" ".join(cur)); cur = []
                    cur.append(bl.strip()[5:].strip())
                elif cur:
                    cur.append(bl.strip())
            if cur:
                items.append(" ".join(cur))
            story.append(ListFlowable(
                [ListItem(Paragraph(inline(it), S["para"]), leftIndent=10) for it in items],
                bulletType="bullet" if kind == "itemize" else "1",
                start="-" if kind == "itemize" else 1,
                leftIndent=14, bulletFontSize=8))
            continue

        if s in ("\\centering", "\\newpage", "\\clearpage") or s.startswith("\\label{") \
                or s.startswith("\\usepackage") or s.startswith("\\setlength") \
                or s.startswith("\\hypersetup") or s.startswith("\\pagestyle") \
                or s.startswith("\\fancy") or s.startswith("\\renewcommand") \
                or s.startswith("\\captionsetup") or s.startswith("\\title{") \
                or s.startswith("\\author{") or s.startswith("\\date{"):
            i += 1; continue
        if s.startswith("\\begin{center}") or s.startswith("\\end{center}"):
            i += 1; continue

        pending.append(s)
        i += 1
    flush()
    return story


def take_env(lines, i, name):
    block = []
    i += 1
    depth = 1
    while i < len(lines) and depth:
        raw = lines[i]
        if raw.strip().startswith("\\begin{" + name):
            depth += 1
        if raw.strip().startswith("\\end{" + name):
            depth -= 1
            if depth == 0:
                i += 1
                break
        if depth:
            block.append(raw)
        i += 1
    return "\n".join(block), i


def make_toc_flowables(entries):
    if not entries:
        return [Spacer(1, 9.2 * cm)]
    data = []
    for level, text, page in entries:
        indent = {1: 0, 2: 16, 3: 32}.get(level, 0)
        st = {1: S["toc1"], 2: S["toc2"], 3: S["toc3"]}[level]
        label = Paragraph(("&nbsp;" * indent) + inline(text), st)
        num = Paragraph(str(page), ParagraphStyle("tocpage", parent=S["small"], alignment=2))
        data.append([label, num])
    avail = A4[0] - 4.4 * cm
    t = Table(data, colWidths=[avail - 1.4 * cm, 1.4 * cm])
    t.setStyle(TableStyle([
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("LEFTPADDING", (0, 0), (-1, -1), 0),
        ("RIGHTPADDING", (0, 0), (-1, -1), 0),
        ("BOTTOMPADDING", (0, 0), (-1, -1), 1.5),
        ("LINEBELOW", (0, -1), (-1, -1), 0.5, colors.black),
    ]))
    return [t, PageBreak()]


def build_story_with_toc(tex, entries):
    story = build_story(tex)
    # build_story inserts a Spacer marker for the TOC; replace it with the
    # real entries now that page numbers are known.
    toc = make_toc_flowables(entries)
    out = []
    replaced = False
    for f in story:
        if isinstance(f, Spacer) and getattr(f, "_is_toc_marker", False) and not replaced:
            out.extend(toc)
            replaced = True
        else:
            out.append(f)
    if not replaced:
        out = toc + out
    return out


def mark_toc(story):
    for f in story:
        if isinstance(f, Spacer):
            f._is_toc_marker = True
            return


def main():
    tex = TEX.read_text(encoding="utf-8")
    entries = []
    for _ in range(3):
        story = build_story_with_toc(tex, entries)
        doc = Doc(str(TMP), pagesize=A4, leftMargin=2.2 * cm, rightMargin=2.2 * cm,
                  topMargin=1.9 * cm, bottomMargin=1.7 * cm,
                  title="Smart Home++ Final Project Report", author="AccioCloud")
        doc.build(story)
        new_entries = [(lvl, txt, page) for lvl, txt, page in doc.toc_entries]
        if new_entries == entries:
            break
        entries = new_entries
    print("compiled", TMP, "pages", doc.page, "toc entries", len(entries))


if __name__ == "__main__":
    main()

