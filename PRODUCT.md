# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Ontario Tech University students who want to know where their marks stand: what a course
is worth so far, what they need on the final, and what their cGPA is or will be. They
come a few times a term (after a mark comes back, before a final, when planning), on a
computer or a phone, usually from areeb-ece.github.io or from PrereqFlow or OTU Calendar.

## Product Purpose

A grade calculator that follows a student's own spreadsheet: assessments with weights,
marks typed as scores, bonus marks, dropped lowest marks, ranked weights. It shows the
current and projected mark, the mark needed on the final for each letter (including a
final that must be passed on its own), and the cGPA across terms with repeated courses
counted once. Success: the student enters their marks once and trusts the number.

## Positioning

- Everything runs in the browser tab. The Content Security Policy has `connect-src 'none'`;
  grades are saved in localStorage and never uploaded.
- Part of a small suite with PrereqFlow and OTU Calendar: OTU Calendar's saved schedule
  creates the courses; PrereqFlow's completed courses and program show which grades are
  missing and what is left; GPA Tools publishes grades for the others to read.
- The grade engine is pure and tested; the page does no maths of its own.

## Operating Context

- Scale: Ontario Tech's undergraduate grading scale (A+ 4.3 to F 0). Rounding to a whole
  percent before the letter is a setting, because the policy doesn't say.
- Repeats: of several attempts at one course, the one with the most grade points counts.
- Input: typed marks, a transcript letter, a backup `.json`, or a spreadsheet (`.xlsx`).
- Served at areeb-ece.github.io/GPATools/ from its own repo; static, no build step.

## Capabilities and Constraints

- Courses by term, per-course assessments, final-grade mode, final-exam targets, program
  view with a target cGPA, import (OTU Calendar, .xlsx, .json) and Save .json.
- Strict CSP, no dependencies, no inline styles. Uses the shared design system.
- Shared storage keys: reads `otu.schedule.v1`, `prereqflow.session.v2`,
  `prereqflow.plan.v1`; writes `otu.grades.v1` and its own `gpatools.v1`.
- Not an official Ontario Tech application. The letter scale and the repeat rule follow
  the grading policy as the author reads it; the student's transcript is the authority.

## Brand Commitments

- Name: GPA Tools; wordmark GPA/TOOLS; "made by areeb", lowercase.
- Shares the look of areeb-ece.github.io: Libre Franklin for text, mononoki for codes,
  marks, letters and figures.
- Voice: plain and short; says what happens to the student's data.

## Evidence on Hand

- The built-in sample uses DEMO course codes and is labelled fictional.
- No real transcripts, users, testimonials or usage numbers exist.

## Product Principles

1. Privacy is shown, not claimed: grades never leave the tab.
2. No silent loss: every change is saved, every delete can be undone.
3. Show the working: the same numbers a spreadsheet would, with the rule behind them.
4. One family: looks and data match the portfolio and the other two tools.

## Accessibility & Inclusion

WCAG 2.2 AA in every shared theme: contrast, visible focus, full keyboard use (including
Enter to move between marks and dialogs), reduced motion and the shared "Animations"
switch respected, usable on a phone. Status is never colour alone.
