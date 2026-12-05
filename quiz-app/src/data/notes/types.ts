// One-line revision notes for the CS syllabus (units 1–10) and General Paper 1 (unit 11).
//
// Each note is a single line. Formatting inside a note:
//   **text**  bold (key term)
//   `text`    code / formula
// A leading "!" marks a high-yield line: a fact past papers test repeatedly.
// The "High-yield only" filter in the notes view shows only those lines.

export interface NoteSection {
  title: string
  // The question bank's conceptName for this topic, used for the PYQ count and the practise button.
  concept?: string
  notes: string[]
}

export interface UnitNotes {
  unit: number
  sections: NoteSection[]
}
