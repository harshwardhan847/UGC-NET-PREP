"use client"

import React, { useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react"
import { History, Maximize2, Minimize2, Play, Search, Star, X } from "lucide-react"
import { NOTES } from "@/data/notes"
import { PAPER1_UNIT_ID, unitById } from "@/lib/constants"
import { useStudyData } from "@/hooks/useStudyData"
import { useSettings } from "@/lib/settings"
import { buildConceptQuiz } from "@/lib/quizBuilders"
import type { QuizConfig } from "@/hooks/useQuizState"
import { cn } from "@/lib/utils"
import { Button, Kbd, Panel } from "./ui"

const LAST_SECTION_KEY = "ugc-notes:last-section"
// A section counts as "current" once its top scrolls above this line (px from the top of the viewport)
const ACTIVE_LINE = 170

interface Item {
  text: string
  fav: boolean
  search: string
}

interface Section {
  id: string
  title: string
  concept?: string
  items: Item[]
}

interface Unit {
  unit: number
  // "Unit 4" for CS units, "Paper 1" for the general paper
  label: string
  // Number shown in the chips and the unit index ("P1" for the general paper)
  badge: string
  name: string
  short: string
  sections: Section[]
}

const plainText = (s: string) => s.replace(/\*\*|`/g, "").toLowerCase()

// Parsed once: the notes are static
const UNITS_NOTES: Unit[] = NOTES.map(u => {
  const info = unitById(u.unit)
  const isP1 = u.unit === PAPER1_UNIT_ID
  return {
    unit: u.unit,
    label: isP1 ? "Paper 1" : `Unit ${u.unit}`,
    badge: isP1 ? "P1" : String(u.unit),
    name: info?.name ?? `Unit ${u.unit}`,
    short: info?.short ?? `Unit ${u.unit}`,
    sections: u.sections.map((s, i) => ({
      id: `notes-u${u.unit}-s${i}`,
      title: s.title,
      concept: s.concept,
      items: s.notes.map(n => {
        const fav = n.startsWith("!")
        const text = fav ? n.slice(1) : n
        return { text, fav, search: `${plainText(text)} ${s.title.toLowerCase()}` }
      })
    }))
  }
})

const TOTAL_NOTES = UNITS_NOTES.reduce((n, u) => n + u.sections.reduce((m, s) => m + s.items.length, 0), 0)
const TOTAL_FAVS = UNITS_NOTES.reduce((n, u) => n + u.sections.reduce((m, s) => m + s.items.filter(i => i.fav).length, 0), 0)
const SECTION_BY_ID = new Map(UNITS_NOTES.flatMap(u => u.sections.map(s => [s.id, { unit: u, section: s }] as const)))

const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")

function Highlight({ text, pattern }: { text: string; pattern: RegExp | null }) {
  if (!pattern) return <>{text}</>
  const parts = text.split(pattern)
  return (
    <>
      {parts.map((p, i) =>
        i % 2 === 1 ? (
          <mark key={i} className="bg-amber-200/80 dark:bg-amber-400/30 text-inherit rounded-sm px-0.5">{p}</mark>
        ) : (
          <React.Fragment key={i}>{p}</React.Fragment>
        )
      )}
    </>
  )
}

// Renders **bold** and `code` inside a note line
function NoteText({ text, pattern }: { text: string; pattern: RegExp | null }) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g)
  return (
    <>
      {parts.map((p, i) => {
        if (p.length > 4 && p.startsWith("**") && p.endsWith("**")) {
          return (
            <strong key={i} className="font-semibold text-neutral-900 dark:text-white">
              <Highlight text={p.slice(2, -2)} pattern={pattern} />
            </strong>
          )
        }
        if (p.length > 2 && p.startsWith("`") && p.endsWith("`")) {
          return (
            <code key={i} className="font-mono text-[0.86em] px-1 py-px rounded bg-neutral-100 dark:bg-neutral-800 text-neutral-800 dark:text-neutral-200 whitespace-pre-wrap">
              <Highlight text={p.slice(1, -1)} pattern={pattern} />
            </code>
          )
        }
        return <Highlight key={i} text={p} pattern={pattern} />
      })}
    </>
  )
}

interface RevisionNotesProps {
  onStartQuiz: (config: QuizConfig) => void
  // Full screen hides the app navigation (handled by the page) and the unit index here
  fullScreen: boolean
  onFullScreenChange: (fullScreen: boolean) => void
}

export default function RevisionNotes({ onStartQuiz, fullScreen, onFullScreenChange }: RevisionNotesProps) {
  const { questions } = useStudyData()
  const { settings } = useSettings()

  const [query, setQuery] = useState("")
  const [favOnly, setFavOnly] = useState(false)
  const [activeSectionId, setActiveSectionId] = useState(UNITS_NOTES[0].sections[0].id)
  const [resumeId, setResumeId] = useState<string | null>(() => {
    if (typeof window === "undefined") return null
    try {
      const id = localStorage.getItem(LAST_SECTION_KEY)
      return id && SECTION_BY_ID.has(id) && id !== UNITS_NOTES[0].sections[0].id ? id : null
    } catch {
      return null
    }
  })

  const rootRef = useRef<HTMLDivElement>(null)
  const searchRef = useRef<HTMLInputElement>(null)
  const chipRowRef = useRef<HTMLDivElement>(null)
  // Section to scroll to once a cleared filter has re-rendered it
  const pendingScroll = useRef<string | null>(null)

  const deferredQuery = useDeferredValue(query)
  const terms = useMemo(() => deferredQuery.trim().toLowerCase().split(/\s+/).filter(Boolean), [deferredQuery])
  const pattern = useMemo(() => (terms.length ? new RegExp(`(${terms.map(escapeRegExp).join("|")})`, "gi") : null), [terms])
  const filtering = terms.length > 0 || favOnly

  const visible = useMemo(() => {
    if (!filtering) return UNITS_NOTES
    return UNITS_NOTES.map(u => ({
      ...u,
      sections: u.sections
        .map(s => ({ ...s, items: s.items.filter(i => (!favOnly || i.fav) && terms.every(t => i.search.includes(t))) }))
        .filter(s => s.items.length > 0)
    })).filter(u => u.sections.length > 0)
  }, [filtering, favOnly, terms])

  const shownCount = useMemo(() => visible.reduce((n, u) => n + u.sections.reduce((m, s) => m + s.items.length, 0), 0), [visible])

  // Past-paper counts per unit and per concept
  const pyqCounts = useMemo(() => {
    const byUnit = new Map<number, number>()
    const byConcept = new Map<string, number>()
    for (const q of questions) {
      byUnit.set(q.unit, (byUnit.get(q.unit) ?? 0) + 1)
      const key = `${q.unit}|${q.conceptName}`
      byConcept.set(key, (byConcept.get(key) ?? 0) + 1)
    }
    return { byUnit, byConcept }
  }, [questions])

  const activeUnit = SECTION_BY_ID.get(activeSectionId)?.unit.unit ?? 1

  // Scroll-spy: the app scrolls inside <main>, not the window
  useEffect(() => {
    const scroller = rootRef.current?.closest("main")
    if (!scroller) return
    let frame = 0
    const measure = (save: boolean) => {
      const nodes = rootRef.current?.querySelectorAll<HTMLElement>("[data-note-section]")
      if (!nodes || nodes.length === 0) return
      let current = nodes[0].id
      for (const node of nodes) {
        if (node.getBoundingClientRect().top <= ACTIVE_LINE) current = node.id
        else break
      }
      setActiveSectionId(prev => (prev === current ? prev : current))
      if (save) {
        try {
          localStorage.setItem(LAST_SECTION_KEY, current)
        } catch {}
      }
    }
    const onScroll = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(() => measure(true))
    }
    measure(false)
    scroller.addEventListener("scroll", onScroll, { passive: true })
    return () => {
      cancelAnimationFrame(frame)
      scroller.removeEventListener("scroll", onScroll)
    }
  }, [visible])

  useEffect(() => {
    if (!pendingScroll.current) return
    document.getElementById(pendingScroll.current)?.scrollIntoView({ behavior: "smooth", block: "start" })
    pendingScroll.current = null
  }, [visible])

  // Keep the active unit chip in view on small screens
  useEffect(() => {
    const row = chipRowRef.current
    const chip = row?.querySelector<HTMLElement>(`[data-unit-chip="${activeUnit}"]`)
    if (row && chip) row.scrollTo({ left: chip.offsetLeft - row.clientWidth / 2 + chip.clientWidth / 2, behavior: "smooth" })
  }, [activeUnit])

  // Shortcuts: "/" focuses search, "f" toggles full screen, Esc leaves full screen
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName)) return
      if (e.key === "/") {
        e.preventDefault()
        searchRef.current?.focus()
      } else if (e.key === "f" || e.key === "F") {
        e.preventDefault()
        onFullScreenChange(!fullScreen)
      } else if (e.key === "Escape" && fullScreen) {
        onFullScreenChange(false)
      }
    }
    window.addEventListener("keydown", onKey)
    return () => window.removeEventListener("keydown", onKey)
  }, [fullScreen, onFullScreenChange])

  const jumpTo = useCallback((id: string) => {
    const el = document.getElementById(id)
    if (el) {
      el.scrollIntoView({ behavior: "smooth", block: "start" })
      return
    }
    // Hidden by the current filter: clear it, then scroll after the re-render
    pendingScroll.current = id
    setQuery("")
    setFavOnly(false)
  }, [])

  const jumpToUnit = (unit: number) => {
    const target = visible.find(u => u.unit === unit)?.sections[0]?.id ?? UNITS_NOTES.find(u => u.unit === unit)?.sections[0].id
    if (target) jumpTo(target)
  }

  const resume = resumeId ? SECTION_BY_ID.get(resumeId) : undefined

  return (
    <div ref={rootRef} className={cn("mx-auto px-4 sm:px-6 pb-16", fullScreen ? "max-w-5xl" : "max-w-6xl")}>
      <div className="pt-6 sm:pt-8 pb-4">
        <h1 className="text-2xl font-semibold tracking-tight">Revision notes</h1>
        <p className="text-neutral-600 dark:text-neutral-400 mt-1">
          One-line notes for all 10 CS units and Paper 1, built from what past papers ask. {TOTAL_NOTES} notes; the {TOTAL_FAVS} starred ones are the most-tested facts.
        </p>
      </div>

      {/* Toolbar: stays visible while scrolling */}
      <div className="sticky top-0 z-20 -mx-4 sm:-mx-6 px-4 sm:px-6 py-3 bg-[var(--background)]/95 backdrop-blur border-b border-neutral-200 dark:border-neutral-800 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <div className="relative flex-1 min-w-[200px]">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-neutral-400 pointer-events-none" />
            <input
              ref={searchRef}
              type="search"
              value={query}
              onChange={e => setQuery(e.target.value)}
              onKeyDown={e => {
                if (e.key === "Escape") {
                  setQuery("")
                  e.currentTarget.blur()
                }
              }}
              placeholder="Search notes, e.g. BCNF, Amdahl, RAID 5"
              aria-label="Search notes"
              className="w-full h-10 pl-9 pr-16 rounded-lg border border-neutral-300 dark:border-neutral-700 bg-white dark:bg-neutral-900 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
            />
            <div className="absolute right-2 top-1/2 -translate-y-1/2 flex items-center">
              {query ? (
                <button onClick={() => setQuery("")} className="p-1 rounded text-neutral-400 hover:text-neutral-700 dark:hover:text-neutral-200 cursor-pointer" aria-label="Clear search">
                  <X className="w-4 h-4" />
                </button>
              ) : (
                <span className="hidden sm:inline"><Kbd>/</Kbd></span>
              )}
            </div>
          </div>
          <button
            onClick={() => setFavOnly(v => !v)}
            aria-pressed={favOnly}
            className={cn(
              "inline-flex items-center gap-1.5 h-10 px-3 rounded-lg border text-sm font-medium transition-colors cursor-pointer",
              favOnly
                ? "bg-amber-500/10 border-amber-500/60 text-amber-700 dark:text-amber-300"
                : "border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300 hover:border-amber-400"
            )}
          >
            <Star className={cn("w-4 h-4", favOnly && "fill-current")} />
            High-yield only
          </button>
          {resume && (
            <Button
              variant="secondary"
              className="h-10"
              onClick={() => {
                jumpTo(resume.section.id)
                setResumeId(null)
              }}
            >
              <History className="w-4 h-4" />
              <span className="truncate max-w-[220px]">Resume: {resume.unit.label}, {resume.section.title}</span>
            </Button>
          )}
          <Button
            variant={fullScreen ? "primary" : "secondary"}
            className="h-10"
            onClick={() => onFullScreenChange(!fullScreen)}
            aria-pressed={fullScreen}
            title={fullScreen ? "Exit full screen (F or Esc)" : "Hide the sidebars and read full screen (F)"}
          >
            {fullScreen ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            {fullScreen ? "Exit full screen" : "Full screen"}
          </Button>
        </div>

        {/* Unit chips: on small screens, and in full screen where the unit index is hidden */}
        <div ref={chipRowRef} className={cn(!fullScreen && "lg:hidden", "flex gap-1.5 overflow-x-auto -mx-1 px-1 pb-0.5 [scrollbar-width:none]")}>
          {UNITS_NOTES.map(u => {
            const has = visible.some(v => v.unit === u.unit)
            return (
              <button
                key={u.unit}
                data-unit-chip={u.unit}
                onClick={() => jumpToUnit(u.unit)}
                disabled={!has}
                className={cn(
                  "shrink-0 h-8 px-3 rounded-full border text-xs font-medium whitespace-nowrap cursor-pointer disabled:opacity-35 disabled:cursor-default",
                  activeUnit === u.unit
                    ? "bg-brand-600 border-brand-600 text-white"
                    : "border-neutral-300 dark:border-neutral-700 text-neutral-600 dark:text-neutral-300"
                )}
              >
                {u.unit === PAPER1_UNIT_ID ? u.short : `${u.badge}. ${u.short}`}
              </button>
            )
          })}
        </div>

        {filtering && (
          <div className="text-xs text-neutral-500">
            {shownCount === 0 ? "No notes match." : `Showing ${shownCount} of ${TOTAL_NOTES} notes`}
            <button
              onClick={() => {
                setQuery("")
                setFavOnly(false)
              }}
              className="ml-2 text-brand-600 dark:text-brand-400 hover:underline cursor-pointer"
            >
              Show all
            </button>
          </div>
        )}
      </div>

      <div className={cn("grid grid-cols-1 gap-8 items-start pt-6", !fullScreen && "lg:grid-cols-[230px_1fr]")}>
        {/* Unit index on large screens */}
        <nav className={cn("hidden sticky top-24 max-h-[calc(100dvh-7rem)] overflow-y-auto space-y-0.5", !fullScreen && "lg:block")} aria-label="Units">
          {UNITS_NOTES.map(u => {
            const v = visible.find(x => x.unit === u.unit)
            const count = v ? v.sections.reduce((n, s) => n + s.items.length, 0) : 0
            const isActive = activeUnit === u.unit
            return (
              <div key={u.unit}>
                <button
                  onClick={() => jumpToUnit(u.unit)}
                  disabled={!v}
                  aria-current={isActive ? "true" : undefined}
                  className={cn(
                    "w-full text-left px-3 py-2 rounded-lg text-sm transition-colors cursor-pointer disabled:opacity-35 disabled:cursor-default flex items-baseline justify-between gap-2",
                    isActive
                      ? "bg-brand-50 dark:bg-brand-500/10 text-brand-800 dark:text-brand-200 font-semibold"
                      : "text-neutral-700 dark:text-neutral-300 hover:bg-neutral-100 dark:hover:bg-neutral-800/60"
                  )}
                >
                  <span className="truncate">
                    <span className="text-neutral-400 tabular-nums mr-1.5 font-normal">{u.badge}</span>
                    {u.short}
                  </span>
                  <span className="text-[11px] text-neutral-500 tabular-nums font-normal shrink-0">{count}</span>
                </button>
                {/* Topics of the current unit */}
                {isActive && v && (
                  <div className="ml-6 my-1 border-l border-neutral-200 dark:border-neutral-800">
                    {v.sections.map(s => (
                      <button
                        key={s.id}
                        onClick={() => jumpTo(s.id)}
                        className={cn(
                          "block w-full text-left pl-3 pr-1 py-1 text-xs leading-snug cursor-pointer -ml-px border-l",
                          activeSectionId === s.id
                            ? "border-brand-500 text-brand-700 dark:text-brand-300 font-medium"
                            : "border-transparent text-neutral-500 hover:text-neutral-800 dark:hover:text-neutral-200"
                        )}
                      >
                        {s.title}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )
          })}
        </nav>

        <div className="min-w-0 space-y-12">
          {visible.length === 0 && (
            <div className="text-center py-16 text-neutral-500">
              <Search className="w-8 h-8 mx-auto mb-3 text-neutral-300 dark:text-neutral-700" />
              Nothing matches “{query.trim()}”{favOnly ? " in the high-yield notes" : ""}.
            </div>
          )}

          {visible.map(u => (
            <section key={u.unit} aria-labelledby={`notes-unit-${u.unit}`} className="space-y-4">
              <header className="space-y-2">
                <div className="text-xs font-semibold tracking-wide text-brand-600 dark:text-brand-400 uppercase">{u.label}</div>
                <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                  <h2 id={`notes-unit-${u.unit}`} className="text-xl sm:text-2xl font-semibold tracking-tight">{u.name}</h2>
                  <span className="text-sm text-neutral-500 tabular-nums">{pyqCounts.byUnit.get(u.unit) ?? 0} past questions</span>
                </div>
              </header>

              {u.sections.map(s => {
                const pyqs = s.concept ? pyqCounts.byConcept.get(`${u.unit}|${s.concept}`) ?? 0 : 0
                return (
                  <Panel key={s.id} id={s.id} data-note-section="" className={cn("scroll-mt-40 overflow-hidden", !fullScreen && "lg:scroll-mt-24")}>
                    <div className="flex items-center justify-between gap-3 px-4 sm:px-5 py-3 border-b border-neutral-100 dark:border-neutral-800 bg-neutral-50/70 dark:bg-neutral-950/30">
                      <div className="min-w-0">
                        <h3 className="text-[15px] font-semibold leading-snug">{s.title}</h3>
                        {pyqs > 0 && <div className="text-xs text-neutral-500 mt-0.5 tabular-nums">Asked {pyqs} times in past papers</div>}
                      </div>
                      {s.concept && pyqs > 0 && (
                        <Button size="sm" variant="ghost" className="shrink-0" onClick={() => onStartQuiz(buildConceptQuiz(questions, u.unit, s.concept!, settings))}>
                          <Play className="w-3.5 h-3.5" />
                          Practise
                        </Button>
                      )}
                    </div>
                    <ul className="px-4 sm:px-5 py-3 space-y-2">
                      {s.items.map((item, i) => (
                        <li key={i} className="flex gap-2.5 text-[15px] leading-relaxed text-neutral-700 dark:text-neutral-300">
                          {item.fav ? (
                            <Star className="w-3.5 h-3.5 mt-[5px] shrink-0 text-amber-500 fill-amber-400" aria-label="High-yield" />
                          ) : (
                            <span className="w-3.5 shrink-0 flex justify-center pt-[10px]" aria-hidden>
                              <span className="w-1 h-1 rounded-full bg-neutral-400 dark:bg-neutral-600" />
                            </span>
                          )}
                          <span className="min-w-0 break-words">
                            <NoteText text={item.text} pattern={pattern} />
                          </span>
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )
              })}
            </section>
          ))}

          {!filtering && (
            <p className="text-sm text-neutral-500 border-t border-neutral-200 dark:border-neutral-800 pt-6">
              That’s the whole CS syllabus. Paper 1 isn’t covered here. Use Practise on any topic to test yourself on its past questions.
            </p>
          )}
        </div>
      </div>
    </div>
  )
}
