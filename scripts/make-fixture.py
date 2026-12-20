"""Writes tests/fixtures/sample-grades.xlsx: a fictional grade workbook in the layout
js/sheet.js reads. Run: python3 -I scripts/make-fixture.py"""
import os
from openpyxl import Workbook

wb = Workbook()

# master sheet
m = wb.active
m.title = "Master Grades Sheet"
m.append(["Course", "Course Code", "Letter Grade", "GPA", None])
rows = [
    ("Physics 1", "PHY1010U", "A", 4.0, 87.5),
    ("Lin Alg (attempt 2)", None, "B+", 3.3, 78),
    ("Calc 1", "MATH1010U", "A-", 3.7, 82.5),
    ("Psych", "PSYC1000U", None, None, None),
    ("Chem", None, None, 0.0, None),
    ("English", "ENGL1020U", "B", 3.0, 74),
]
for r in rows:
    m.append(list(r))
m["J3"], m["K3"], m["L3"] = "GPA SCHEME", "Points", "Min %"
for i, (l, p, lo) in enumerate([("A+", 4.3, 90), ("A", 4.0, 85), ("A-", 3.7, 80), ("B+", 3.3, 77), ("B", 3.0, 73),
                                ("B-", 2.7, 70), ("C+", 2.3, 67), ("C", 2.0, 60), ("D", 1.0, 50), ("F", 0, 0)]):
    m.cell(row=4 + i, column=10, value=l)
    m.cell(row=4 + i, column=11, value=p)
    m.cell(row=4 + i, column=12, value=lo)


def block(ws, row, col, assessments, fa=True):
    for i, h in enumerate(["Assessment", "Mark", "Value", "Weighted"]):
        ws.cell(row=row, column=col + i, value=h)
    r = row + 1
    for name, mark, value in assessments:
        ws.cell(row=r, column=col, value=name)
        ws.cell(row=r, column=col + 1, value=mark)
        ws.cell(row=r, column=col + 2, value=value)
        r += 1
    if fa:
        ws.cell(row=r, column=col, value="Final Average")
        ws.cell(row=r, column=col + 1, value=f"=SUM({chr(64 + col + 1)}{row + 1}:{chr(64 + col + 1)}{r - 1})")


def title(ws, row, c1, c2, text):
    ws.cell(row=row, column=c1, value=text)
    ws.merge_cells(start_row=row, start_column=c1, end_row=row, end_column=c2)


# Fall 26: 3 blocks in row 2 and 3 in row 18, titles merged above; two share a title
f = wb.create_sheet("Fall 26")
simple = [("Quizzes", 85, 0.2), ("Midterm", 70, 0.3), ("Final Exam", None, 0.5), ("Spare", None, 0)]
for (c1, c2, t) in [(1, 4, "Psych"), (6, 9, "Math"), (11, 14, "Math")]:
    title(f, 1, c1, c2, t)
    block(f, 2, c1, simple)
for (c1, c2, t) in [(1, 4, "Stats"), (6, 9, "Bio"), (11, 14, "Art")]:
    title(f, 17, c1, c2, t)
    block(f, 18, c1, simple)

# formula marks and values
c2s = wb.create_sheet("Calc 2")
block(c2s, 1, 1, [
    ("Quizzes", "=(21.4/25)*100", 0.1),
    ("Readiness", 0, 0.05),
    ("Midterm", "=45/60*100", "=375/8/100"),
    ("Project", 88.25, "=0.75-C4"),
    ("Final Exam", None, 0.1),
    ("Spare", None, 0),
])

# unnamed bonus row: total 1.03
p = wb.create_sheet("Phys Lab")
block(p, 1, 1, [("Labs", 80, 0.5), ("Exam", 70, 0.5), (None, 100, 0.03)])

# named bonus
s = wb.create_sheet("SLC")
block(s, 1, 1, [("Quiz", 75, 0.5), ("Exam", 65, 0.5), ("SLC Bonus", 100, 0.02)])

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "tests", "fixtures", "sample-grades.xlsx")
os.makedirs(os.path.dirname(out), exist_ok=True)
wb.save(out)
print("wrote", os.path.normpath(out))
