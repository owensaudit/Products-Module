import { randomUUID } from "node:crypto";
import { columnCounts, columnSaysNotContacted, isAgeOrBirthdayHeader, isPrivateHeader, normalizeChannel, normalizeStatus, parseDate, suggestMapping } from "./fields.js";
import { addYearsIso, appointmentPlace, assignedNames, calendarMarks, canonicalRosterStatus, formatAssigned, formatPhone, friendlyBrotherName, localIsoDate, rosterFields, rosterStatusKey, sheetDay, shiftIso, visitLogLabel } from "./roster.js";

export const CALENDAR_NAME = "Elders Quorum Calendar";

export const PRESIDENCY_ROLES = [
  "President",
  "1st Counselor",
  "2nd Counselor",
  "Secretary",
  "Asst. Secretary",
];

export const PRESIDENCY = [
  { name: "Mark Lillenberg", role: PRESIDENCY_ROLES[0] },
  { name: "Tyler Sanders", role: PRESIDENCY_ROLES[1] },
  { name: "Brad Conger", role: PRESIDENCY_ROLES[2] },
  { name: "Harrison Bardo", role: PRESIDENCY_ROLES[3] },
  { name: "Josh Owens", role: PRESIDENCY_ROLES[4] },
];

export const CHANNELS = ["text", "phone", "email", "in_person"];

export const OUTREACH_STATUSES = ["planned", "contacted", "no_reply", "replied", "declined"];

export const WEDNESDAY_SLOTS = [
  { key: "wed-1900", label: "7:00 pm" },
  { key: "wed-1915", label: "7:15 pm" },
  { key: "wed-1930", label: "7:30 pm" },
  { key: "wed-1945", label: "7:45 pm" },
];

export const SUNDAY_SLOTS = [
  { key: "sun-before", label: "Before church", detail: "Before sacrament meeting starts at 10:30 am" },
  { key: "sun-after", label: "After church", detail: "After sacrament meeting concludes at 12:30 pm" },
];

export const SACRAMENT = {
  starts: "10:30 am",
  concludes: "12:30 pm",
};

export class PortalError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export function emptyState() {
  return {
    people: [],
    outreachAttempts: [],
    visits: [],
    comments: [],
    importMeta: null,
    temporaryVisits: [],
    leaderOutings: [],
    frozen: false,
  };
}

export function setFrozen(state, on) {
  return { ...state, frozen: on === true };
}

export function createId(prefix) {
  return `${prefix}_${randomUUID()}`;
}

function stamp(deps) {
  return {
    id: deps.id ?? createId,
    now: deps.now ?? (() => new Date().toISOString()),
  };
}

function requirePerson(state, personId) {
  const person = state.people.find((item) => item.id === personId);
  if (!person) throw new PortalError("Person not found", 404);
  return person;
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

export function slotsForMonth(month, visits = []) {
  const match = /^(\d{4})-(\d{2})$/.exec(month || "");
  if (!match) throw new PortalError("Month must look like YYYY-MM");
  const year = Number(match[1]);
  const monthNumber = Number(match[2]);
  if (monthNumber < 1 || monthNumber > 12) throw new PortalError("Month must look like YYYY-MM");

  const slots = [];
  const total = daysInMonth(year, monthNumber);
  for (let day = 1; day <= total; day += 1) {
    const date = new Date(Date.UTC(year, monthNumber - 1, day));
    const weekday = date.getUTCDay();
    const iso = `${year}-${String(monthNumber).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
    const definitions = weekday === 3 ? WEDNESDAY_SLOTS : weekday === 0 ? SUNDAY_SLOTS : [];
    const dayType = weekday === 3 ? "wednesday" : weekday === 0 ? "sunday" : null;
    for (const definition of definitions) {
      const visit = visits.find(
        (item) =>
          item.date === iso &&
          item.slotKey === definition.key &&
          (item.status === "scheduled" || item.status === "completed"),
      );
      slots.push({
        id: `${iso}:${definition.key}`,
        date: iso,
        dayType,
        slotKey: definition.key,
        label: definition.label,
        detail: definition.detail || null,
        status: visit ? visit.status : "open",
        visitId: visit ? visit.id : null,
        personId: visit ? visit.personId : null,
      });
    }
  }
  return slots;
}

function attemptCountsAsContact(attempt, person) {
  if (!person) return true;
  const sheetSaysNo = columnSaysNotContacted(person.sheetColumns) || columnSaysNotContacted(attempt.sheetColumns);
  if (!sheetSaysNo) return true;
  if (person.createdAt && attempt.createdAt && attempt.createdAt !== person.createdAt) return true;
  return attempt.status !== "contacted" && attempt.status !== "planned";
}

export function personOutreachStatus(personId, attempts, visits, person = null) {
  if (visits.some((visit) => visit.personId === personId && visit.status === "scheduled")) {
    return "scheduled";
  }
  const mine = attempts
    .filter((attempt) => attempt.personId === personId && attemptCountsAsContact(attempt, person))
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
  const latest = mine[0];
  const completedVisit = visits
    .filter((visit) => visit.personId === personId && visit.status === "completed")
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))[0];
  if (!latest) return completedVisit ? "completed" : "not_contacted";
  if (latest.status === "declined") return "declined";
  if (latest.status === "replied") {
    if (completedVisit && String(completedVisit.createdAt) >= String(latest.createdAt)) return "completed";
    return "replied";
  }
  if (latest.status === "planned") return "not_contacted";
  return "awaiting_reply";
}

function visibleColumns(columns, includePrivate) {
  const source = columns || {};
  const visible = {};
  for (const [key, value] of Object.entries(source)) {
    if (isAgeOrBirthdayHeader(key)) continue;
    if (!includePrivate && isPrivateHeader(key)) continue;
    visible[key] = value;
  }
  return visible;
}

function privateColumnNames(columns) {
  return Object.keys(columns || {}).filter((key) => isPrivateHeader(key) && String(columns[key] ?? "").trim() !== "");
}

function ministeringCycle(person, roster, today) {
  const logged = sheetDay(person.sheetColumns?.["Visited On"]);
  const lastVisited = logged ? visitLogLabel(logged) : "";
  const lastVisitedOn = logged || "";
  const youth = person.list === "youth" || person.group === "priests" || person.group === "teachers";
  const visited = roster.rosterStatusKey === "visited" || roster.rosterStatusKey === "reschedule_visited";
  const due = !youth && visited && logged && today >= addYearsIso(logged, 1);
  if (due) {
    return {
      lastVisited,
      lastVisitedOn,
      visitYearReset: true,
      rosterStatus: "",
      rosterStatusKey: "none",
      appointment: "",
      appointmentPlace: "",
    };
  }
  if (visited) return { lastVisited, lastVisitedOn, visitYearReset: false, appointment: "", appointmentPlace: "" };
  return { lastVisited, lastVisitedOn, visitYearReset: false };
}

export function presentState(state, month, options = {}) {
  const includePrivate = options.includePrivate === true;
  const today = parseDate(options.today) || localIsoDate();
  const slots = slotsForMonth(month, state.visits);
  const people = state.people.map((person) => {
    const roster = rosterFields(person.sheetColumns);
    const cycle = ministeringCycle(person, roster, today);
    const attempts = state.outreachAttempts
      .filter((attempt) => attempt.personId === person.id)
      .slice()
      .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
    const visits = state.visits.filter((visit) => visit.personId === person.id);
    return {
      ...person,
      phone: includePrivate ? formatPhone(person.phone) : "",
      email: includePrivate ? person.email : "",
      phoneOnFile: Boolean(person.phone),
      emailOnFile: Boolean(person.email),
      sheetColumns: visibleColumns(person.sheetColumns, includePrivate),
      privateColumns: privateColumnNames(person.sheetColumns),
      ...roster,
      ...cycle,
      outreachStatus: personOutreachStatus(person.id, state.outreachAttempts, state.visits, person),
      attemptCount: attempts.length,
      latestAttempt: attempts[0]
        ? { ...attempts[0], sheetColumns: visibleColumns(attempts[0].sheetColumns, includePrivate) }
        : null,
      visits,
      commentCount: state.comments.filter((comment) => comment.targetType === "person" && comment.targetId === person.id).length,
    };
  });

  return {
    people,
    outreachAttempts: state.outreachAttempts.map((attempt) => ({
      ...attempt,
      sheetColumns: visibleColumns(attempt.sheetColumns, includePrivate),
    })),
    visits: state.visits,
    comments: state.comments,
    importMeta: state.importMeta,
    month,
    slots,
    presidency: activePresidency(state),
    youthLeadership: presentYouthLeadership(state),
    calendarName: CALENDAR_NAME,
    sacrament: SACRAMENT,
    privateVisible: includePrivate,
    rosterMode: people.some((person) => person.sheetName || person.priesthood || person.rosterStatus || person.appointment),
    calendarMarks: withLeaderOutingMarks(withConsistentMarks(withTemporaryMarks(withYouthDays(calendarMarks({ people, outreachAttempts: state.outreachAttempts, visits: state.visits }), state.directory), state.temporaryVisits), state.directory), state.leaderOutings),
    notifyMarks: buildNotifyMarks({ people, temporaryVisits: state.temporaryVisits, visits: state.visits }),
    temporaryVisits: presentTemporaryVisits(state),
    leaderOutings: presentLeaderOutings(state),
    openMessages: openMessages(state).map((comment) => presentMessage(state, people, comment)),
    youthOpenMessages: openMessages(state, "youth").map((comment) => presentMessage(state, people, comment)),
    directory: presentDirectory(state, includePrivate),
    frozen: state.frozen === true,
    freeze: {
      canOpen: options.freeze?.canOpen === true,
      canEnable: options.freeze?.canEnable === true,
      canDisable: options.freeze?.canDisable === true,
    },
  };
}

function presentDirectory(state, includePrivate) {
  return (Array.isArray(state.directory) ? state.directory : []).map((row) => ({
    id: row.id,
    name: String(row.name || ""),
    members: Array.isArray(row.members) ? row.members : [],
    address: includePrivate ? String(row.address || "") : "",
    phone: includePrivate ? formatPhone(row.phone) : "",
    email: includePrivate ? String(row.email || "") : "",
    memberCompanions: row.memberCompanions && typeof row.memberCompanions === "object" ? row.memberCompanions : {},
    memberVisits: row.memberVisits && typeof row.memberVisits === "object" ? row.memberVisits : {},
    memberMinistryPeople: row.memberMinistryPeople && typeof row.memberMinistryPeople === "object" && !Array.isArray(row.memberMinistryPeople) ? row.memberMinistryPeople : {},
    memberYouthHome: row.memberYouthHome && typeof row.memberYouthHome === "object" ? row.memberYouthHome : {},
    memberYouthDays: row.memberYouthDays && typeof row.memberYouthDays === "object" ? row.memberYouthDays : {},
  }));
}

function presentTemporaryVisits(state) {
  return (Array.isArray(state.temporaryVisits) ? state.temporaryVisits : []).map((row) => ({
    id: String(row?.id || ""),
    month: String(row?.month || ""),
    adultDirectoryId: String(row?.adultDirectoryId || ""),
    adultMember: String(row?.adultMember || ""),
    adultName: String(row?.adultName || ""),
    youthName: String(row?.youthName || ""),
    familyDirectoryId: String(row?.familyDirectoryId || ""),
    familyName: String(row?.familyName || ""),
    meeting: String(row?.meeting || ""),
    meetingDate: String(row?.meetingDate || ""),
    meetingTime: String(row?.meetingTime || ""),
    done: Boolean(row?.done),
    notified: Boolean(row?.notified),
  }));
}

function pushNotice(marks, iso, notice) {
  if (!iso) return;
  if (!marks[iso]) marks[iso] = [];
  marks[iso].push(notice);
}

function buildNotifyMarks({ people = [], temporaryVisits = [], visits = [] } = {}) {
  const marks = {};
  const add = (visitDate, notice) => {
    const iso = sheetDay(visitDate) || (/^\d{4}-\d{2}-\d{2}$/.test(String(visitDate || "")) ? String(visitDate) : "");
    if (!iso) return;
    const item = { ...notice, visitDate: iso };
    pushNotice(marks, shiftIso(iso, -2), item);
    pushNotice(marks, shiftIso(iso, -1), item);
  };
  for (const person of people) {
    const columns = person.sheetColumns || {};
    const key = person.rosterStatusKey || rosterStatusKey(columns.Status);
    const family = columns.Brother || person.sheetName || person.displayName || "";
    if ((key === "scheduled" || key === "reschedule" || key === "driveby") && columns["Apt Notified"] !== "Yes") {
      const label = columns["Apt Date"] || person.appointment || "";
      if (label) {
        add(label, {
          kind: "appointment",
          id: person.id,
          family,
          visitLabel: label,
          notified: false,
          who: "",
        });
      }
    }
    const visitLabel = columns["Visit Date"] || "";
    if (visitLabel && columns["Visit Notified"] !== "Yes") {
      add(visitLabel, {
        kind: "youth-visit",
        id: person.id,
        family,
        visitLabel,
        notified: false,
        who: "",
      });
    }
  }
  for (const visit of visits) {
    if (visit?.status !== "scheduled" || !visit.date || visit.notified) continue;
    const person = people.find((item) => item.id === visit.personId);
    const appointmentDay = sheetDay(person?.sheetColumns?.["Apt Date"] || person?.appointment);
    const day = sheetDay(visit.date) || String(visit.date);
    if (appointmentDay && appointmentDay === day) continue;
    add(day, {
      kind: "visit",
      id: visit.id,
      family: person?.sheetColumns?.Brother || person?.sheetName || person?.displayName || "",
      visitLabel: visit.slotLabel ? `${visit.date} · ${visit.slotLabel}` : String(visit.date),
      notified: false,
      who: "",
    });
  }
  for (const row of temporaryVisits) {
    if (!row || row.done || row.notified || !row.meetingDate || !row.familyName) continue;
    add(row.meetingDate, {
      kind: "temporary",
      id: row.id,
      family: row.familyName,
      visitLabel: row.meeting || row.meetingDate,
      notified: false,
      who: [row.adultName, row.youthName].filter(Boolean).join(" · "),
      adultName: row.adultName || "",
      companion: row.youthName || "",
    });
  }
  return marks;
}

export function markVisitNotified(state, input) {
  const kind = String(input?.kind || "").trim();
  const id = String(input?.id || "").trim();
  if (!id) throw new PortalError("Choose a visit to notify");
  if (kind === "appointment" || kind === "youth-visit") {
    const person = requirePerson(state, id);
    const columns = { ...(person.sheetColumns || {}) };
    if (kind === "appointment") {
      if (!sheetDay(columns["Apt Date"])) throw new PortalError("That visit has no date");
      columns["Apt Notified"] = "Yes";
    } else {
      if (!sheetDay(columns["Visit Date"])) throw new PortalError("That visit has no date");
      columns["Visit Notified"] = "Yes";
    }
    return {
      ...state,
      people: state.people.map((item) => (item.id === id ? { ...item, sheetColumns: columns } : item)),
    };
  }
  if (kind === "temporary") {
    const visits = Array.isArray(state.temporaryVisits) ? state.temporaryVisits : [];
    const current = visits.find((row) => row.id === id);
    if (!current) throw new PortalError("Temporary visit not found", 404);
    if (!current.meetingDate || !current.familyName) throw new PortalError("That visit has no date");
    return {
      ...state,
      temporaryVisits: visits.map((row) => (row.id === id ? { ...row, notified: true } : row)),
    };
  }
  if (kind === "visit") {
    const current = (state.visits || []).find((item) => item.id === id);
    if (!current) throw new PortalError("Visit not found", 404);
    if (current.status === "cancelled") throw new PortalError("That visit is already cancelled");
    return {
      ...state,
      visits: state.visits.map((item) => (item.id === id ? { ...item, notified: true } : item)),
    };
  }
  throw new PortalError("Choose a visit to notify");
}

function withConsistentMarks(marks, directory) {
  const next = { ...marks };
  const add = (iso) => {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return;
    const current = next[iso] || { kinds: [], people: [] };
    const kinds = current.kinds.includes("consistent") ? current.kinds : [...current.kinds, "consistent"];
    next[iso] = { kinds, people: current.people || [] };
  };
  for (const row of directory || []) {
    for (const list of Object.values(row?.memberVisits || {})) {
      for (const item of list || []) add(item?.scheduledDate);
    }
    for (const list of Object.values(row?.memberMinistryPeople || {})) {
      for (const item of list || []) add(item?.scheduledDate);
    }
  }
  return next;
}

function withLeaderOutingMarks(marks, outings) {
  const next = { ...marks };
  for (const row of outings || []) {
    if (!row || row.done || !row.meetingDate) continue;
    const current = next[row.meetingDate] || { kinds: [], people: [] };
    const kinds = current.kinds.includes("outing") ? current.kinds : [...current.kinds, "outing"];
    next[row.meetingDate] = { kinds, people: current.people || [] };
  }
  return next;
}

function presentLeaderOutings(state) {
  return (Array.isArray(state.leaderOutings) ? state.leaderOutings : []).map((row) => ({
    id: String(row?.id || ""),
    leaderPersonId: String(row?.leaderPersonId || ""),
    leaderName: String(row?.leaderName || ""),
    quorum: row?.quorum === "teachers" ? "teachers" : row?.quorum === "brother" ? "brother" : "priests",
    companions: Array.isArray(row?.companions) ? row.companions.map((name) => String(name || "")).filter(Boolean) : [],
    targetKind: row?.targetKind === "person" ? "person" : "household",
    targetDirectoryId: String(row?.targetDirectoryId || ""),
    targetMember: String(row?.targetMember || ""),
    targetLabel: String(row?.targetLabel || ""),
    visitedPeople: Array.isArray(row?.visitedPeople) ? row.visitedPeople.map((name) => String(name || "")).filter(Boolean) : [],
    meeting: String(row?.meeting || ""),
    meetingDate: String(row?.meetingDate || ""),
    meetingTime: String(row?.meetingTime || ""),
    done: Boolean(row?.done),
    doneOn: String(row?.doneOn || ""),
    quarter: String(row?.quarter || ""),
    visitors: Array.isArray(row?.visitors) ? row.visitors.map((name) => String(name || "")).filter(Boolean) : [],
  }));
}

function withTemporaryMarks(marks, visits) {
  const next = { ...marks };
  for (const visit of visits || []) {
    if (!visit || visit.done || !visit.meetingDate) continue;
    const current = next[visit.meetingDate] || { kinds: [], people: [] };
    const kinds = current.kinds.includes("temporary") ? current.kinds : [...current.kinds, "temporary"];
    next[visit.meetingDate] = { kinds, people: current.people || [] };
  }
  return next;
}

function withYouthDays(marks, directory) {
  const next = { ...marks };
  for (const row of directory || []) {
    for (const days of Object.values(row?.memberYouthDays || {})) {
      for (const item of days || []) {
        if (!item?.date) continue;
        const current = next[item.date] || { kinds: [], people: [] };
        const kinds = current.kinds.includes("with_youth") ? current.kinds : [...current.kinds, "with_youth"];
        next[item.date] = { kinds, people: current.people || [] };
      }
    }
  }
  return next;
}

function presentMessage(state, people, comment) {
  const visit = comment.targetType === "visit" ? state.visits.find((item) => item.id === comment.targetId) : null;
  const personId = comment.targetType === "person" ? comment.targetId : visit?.personId || "";
  const person = people.find((item) => item.id === personId);
  return {
    id: comment.id,
    body: comment.body,
    targetType: comment.targetType,
    targetId: comment.targetId,
    personId,
    personName: person ? (person.sheetName || person.displayName || "") : "",
    mentions: mentionedMembers(comment.body, mentionRoster(state, commentServesYouth(state, comment))),
    createdAt: comment.createdAt,
  };
}

function presidencySlot(role, counselorCount) {
  const raw = String(role ?? "").toLowerCase();
  if (raw.includes("assist") || raw.includes("asst")) return 4;
  if (raw.includes("secretary")) return 3;
  if (raw.includes("president")) return 0;
  if (raw.includes("1st") || raw.includes("first")) return 1;
  if (raw.includes("2nd") || raw.includes("second")) return 2;
  if (raw.includes("counselor")) return counselorCount === 0 ? 1 : 2;
  return -1;
}

export function activePresidency(state) {
  const saved = Array.isArray(state?.presidency) ? state.presidency : [];
  const names = PRESIDENCY.map((member) => member.name);
  const phones = Array(PRESIDENCY_ROLES.length).fill("");
  const emails = Array(PRESIDENCY_ROLES.length).fill("");
  let counselors = 0;
  for (const member of saved) {
    const name = String(member?.name ?? "").trim();
    if (!name) continue;
    const raw = String(member?.role ?? "").toLowerCase();
    const slot = presidencySlot(member?.role, counselors);
    if (raw.includes("counselor") && !raw.includes("1st") && !raw.includes("2nd") && !raw.includes("first") && !raw.includes("second")) {
      counselors += 1;
    }
    if (slot >= 0) {
      names[slot] = name;
      phones[slot] = formatPhone(member?.phone);
      emails[slot] = String(member?.email ?? "").trim();
    }
  }
  return PRESIDENCY_ROLES.map((role, index) => ({ name: names[index], role, phone: phones[index], email: emails[index] }));
}

export const YOUTH_ROLE_TEMPLATES = {
  priests: [
    { section: "presidency", role: "President" },
    { section: "presidency", role: "First Assistant" },
    { section: "presidency", role: "Second Assistant" },
    { section: "presidency", role: "Secretary" },
    { section: "adults", role: "Adviser" },
    { section: "adults", role: "Specialist" },
    { section: "adults", role: "Specialist" },
  ],
  teachers: [
    { section: "presidency", role: "President" },
    { section: "presidency", role: "First Counselor" },
    { section: "presidency", role: "Second Counselor" },
    { section: "presidency", role: "Secretary" },
    { section: "adults", role: "Adviser" },
    { section: "adults", role: "Specialist" },
  ],
};

export function presentYouthLeadership(state) {
  const saved = state?.youthLeadership || {};
  const presented = {};
  for (const quorum of Object.keys(YOUTH_ROLE_TEMPLATES)) {
    const rows = Array.isArray(saved[quorum]) ? saved[quorum] : [];
    presented[quorum] = YOUTH_ROLE_TEMPLATES[quorum].map((slot, index) => ({
      section: slot.section,
      role: slot.role,
      name: String(rows[index]?.name ?? "").trim(),
      phone: formatPhone(rows[index]?.phone),
      email: String(rows[index]?.email ?? "").trim(),
    }));
  }
  return presented;
}

export function setYouthLeadership(state, input) {
  const youthLeadership = {};
  for (const quorum of Object.keys(YOUTH_ROLE_TEMPLATES)) {
    const rows = Array.isArray(input?.[quorum]) ? input[quorum] : [];
    youthLeadership[quorum] = YOUTH_ROLE_TEMPLATES[quorum].map((slot, index) => ({
      name: String(rows[index]?.name ?? "").trim(),
      phone: formatPhone(rows[index]?.phone),
      email: String(rows[index]?.email ?? "").trim(),
    }));
  }
  return { ...state, youthLeadership };
}

export function setPresidency(state, members) {
  const list = Array.isArray(members) ? members : [];
  const names = list.map((member) => String(member?.name ?? "").trim());
  if (names.length !== PRESIDENCY_ROLES.length || names.some((name) => !name)) {
    throw new PortalError("Enter a name for each EQ Presidency position");
  }
  return {
    ...state,
    presidency: names.map((name, index) => ({
      name,
      role: PRESIDENCY_ROLES[index],
      phone: formatPhone(list[index]?.phone),
      email: String(list[index]?.email ?? "").trim(),
    })),
  };
}

export function addPerson(state, input, deps = {}) {
  const { id, now } = stamp(deps);
  const displayName = String(input.displayName ?? "").trim();
  if (!displayName) throw new PortalError("A name is required");
  const timestamp = now();
  const group = input.group === "priests" || input.group === "teachers" ? input.group : "";
  const list = input.list === "youth" ? "youth" : "";
  const person = {
    id: id("per"),
    displayName,
    phone: formatPhone(input.phone),
    email: String(input.email ?? "").trim(),
    household: String(input.household ?? "").trim(),
    notes: String(input.notes ?? "").trim(),
    sheetColumns: input.sheetColumns && typeof input.sheetColumns === "object" ? input.sheetColumns : {},
    createdAt: timestamp,
    updatedAt: timestamp,
  };
  if (group) {
    person.group = group;
    const office = group === "teachers" ? "Teacher" : "Priest";
    if (!String(person.sheetColumns.Priesthood || "").trim()) {
      person.sheetColumns = { ...person.sheetColumns, Priesthood: office };
    }
  }
  if (list) person.list = list;
  return { ...state, people: [...state.people, person] };
}

export function removePerson(state, personId) {
  const person = requirePerson(state, personId);
  if (person.list !== "youth") throw new PortalError("Only a youth assignment can be removed");
  return {
    ...state,
    people: state.people.filter((item) => item.id !== personId),
    outreachAttempts: (state.outreachAttempts || []).filter((item) => item.personId !== personId),
    visits: (state.visits || []).filter((item) => item.personId !== personId),
    comments: (state.comments || []).filter((item) => !(item.targetType === "person" && item.targetId === personId)),
  };
}

export function spokenLastName(name) {
  let text = String(name || "")
    .replace(/\([^)]*\)/g, " ")
    .replace(/&amp;/gi, " ")
    .replace(/&/g, " ")
    .replace(/\s+/g, " ")
    .trim();
  if (!text) return "";
  const comma = text.indexOf(",");
  if (comma !== -1) text = text.slice(0, comma);
  else {
    const parts = text.split(" ").filter(Boolean);
    text = parts.length ? parts[parts.length - 1] : "";
  }
  return text.replace(/^[^A-Za-z0-9]+|[^A-Za-z0-9.'-]+$/g, "").trim();
}

export function textOutreachGreeting(name) {
  const last = spokenLastName(name);
  return last ? `Brother ${last}, ` : "Brother, ";
}

export const TEXT_OUTREACH_REST = "The Prune Hill Elders Quorum Presidency would like to visit with you. Are you available any Wednesday around 7pm or Sunday before or after church? We are more than happy to stop by your house or meet at church.";

export function textOutreachDraft(name) {
  return `${textOutreachGreeting(name)}${TEXT_OUTREACH_REST}`;
}

export function textMessageHref(phone, name, body = "") {
  const number = String(phone || "").trim();
  if (!number) return "";
  const message = String(body || "").trim() || textOutreachDraft(name);
  return `sms:${number}?&body=${encodeURIComponent(message)}`;
}

function ensureTextNotes(name, notes) {
  const greeting = textOutreachGreeting(name);
  const value = String(notes ?? "").trim();
  if (!value) return "";
  if (value.startsWith(greeting)) return value;
  const rest = value.replace(/^Brother\b[^,]*,?\s*/i, "").trim();
  return `${greeting}${rest}`.trim();
}

export function logOutreach(state, input, deps = {}) {
  const { id, now } = stamp(deps);
  const person = requirePerson(state, input.personId);
  const channel = normalizeChannel(input.channel);
  if (!CHANNELS.includes(channel)) throw new PortalError("Channel must be text, phone, email, or in person");
  const status = normalizeStatus(input.status) || input.status;
  if (!OUTREACH_STATUSES.includes(status)) throw new PortalError("Outreach status is not recognized");
  const date = parseDate(input.date);
  if (!date) throw new PortalError("Outreach date must be YYYY-MM-DD or M/D/YYYY");
  let notes = String(input.notes ?? "").trim();
  if (channel === "text") notes = ensureTextNotes(person.sheetName || person.displayName, notes);
  const attempt = {
    id: id("out"),
    personId: input.personId,
    channel,
    date,
    status,
    notes,
    sheetColumns: String(input.by ?? "").trim() ? { By: String(input.by).trim() } : {},
    createdAt: now(),
  };
  return { ...state, outreachAttempts: [...state.outreachAttempts, attempt] };
}

export function removeOutreach(state, attemptId) {
  const attempt = (state.outreachAttempts || []).find((item) => item.id === attemptId);
  if (!attempt) throw new PortalError("Outreach row not found", 404);
  return {
    ...state,
    outreachAttempts: state.outreachAttempts.filter((item) => item.id !== attemptId),
  };
}

export function updateOutreach(state, attemptId, input) {
  const attempt = state.outreachAttempts.find((item) => item.id === attemptId);
  if (!attempt) throw new PortalError("Outreach row not found");
  const rawChannel = String(input.channel ?? "").trim();
  const channel = rawChannel === "driveby" ? "driveby" : normalizeChannel(rawChannel);
  if (![...CHANNELS, "driveby"].includes(channel)) {
    throw new PortalError("Channel must be text, phone, email, or in person");
  }
  const date = parseDate(input.date);
  if (!date) throw new PortalError("Outreach date must be YYYY-MM-DD or M/D/YYYY");
  const by = String(input.by ?? "").trim();
  const sheetColumns = { ...(attempt.sheetColumns || {}) };
  if (by) sheetColumns.By = by;
  else delete sheetColumns.By;
  return {
    ...state,
    outreachAttempts: state.outreachAttempts.map((item) => (item.id === attemptId ? { ...item, channel, date, sheetColumns } : item)),
  };
}

export function scheduleVisit(state, input, deps = {}) {
  const { id, now } = stamp(deps);
  const person = requirePerson(state, input.personId);
  const replyChannel = normalizeChannel(input.replyChannel);
  if (!CHANNELS.includes(replyChannel)) {
    throw new PortalError("Reply channel must be text, phone, email, or in person");
  }
  const date = parseDate(input.date);
  if (!date) throw new PortalError("Visit date must be YYYY-MM-DD or M/D/YYYY");
  const month = date.slice(0, 7);
  const slot = slotsForMonth(month, state.visits).find((item) => item.date === date && item.slotKey === input.slotKey);
  if (!slot) throw new PortalError("Choose a Wednesday 7:00–7:45 pm slot or a Sunday before/after church slot");
  if (slot.status !== "open") throw new PortalError("That slot is already taken");

  const replyDate = parseDate(input.replyDate) || date;
  const timestamp = now();
  const attempt = {
    id: id("out"),
    personId: person.id,
    channel: replyChannel,
    date: replyDate,
    status: "replied",
    notes: String(input.notes ?? "").trim(),
    sheetColumns: {},
    createdAt: timestamp,
  };
  const visit = {
    id: id("vis"),
    personId: person.id,
    date,
    slotKey: slot.slotKey,
    slotLabel: slot.label,
    dayType: slot.dayType,
    replyChannel,
    status: "scheduled",
    notes: String(input.notes ?? "").trim(),
    calendar: {
      name: CALENDAR_NAME,
      intendedFor: PRESIDENCY.map((member) => ({ name: member.name, role: member.role })),
      recordedAt: timestamp,
      externalEventId: null,
    },
    createdAt: timestamp,
  };
  return {
    ...state,
    outreachAttempts: [...state.outreachAttempts, attempt],
    visits: [...state.visits, visit],
  };
}

export function setVisitStatus(state, visitId, status) {
  if (status !== "completed" && status !== "cancelled") {
    throw new PortalError("Visit can be marked completed or cancelled");
  }
  const visit = state.visits.find((item) => item.id === visitId);
  if (!visit) throw new PortalError("Visit not found", 404);
  if (visit.status === "cancelled") throw new PortalError("That visit is already cancelled");
  return {
    ...state,
    visits: state.visits.map((item) => (item.id === visitId ? { ...item, status } : item)),
  };
}

export function appointmentLabel(date, time) {
  const iso = parseDate(date);
  if (!iso) throw new PortalError("Appointment date must be YYYY-MM-DD or M/D/YYYY");
  const match = String(time ?? "").trim().match(/^(\d{1,2}):(\d{2})(?::\d{2})?(?:\.\d+)?$/);
  if (!match) throw new PortalError("Appointment time must be HH:MM");
  let hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour > 23 || minute > 59) throw new PortalError("Appointment time must be HH:MM");
  const suffix = hour >= 12 ? "PM" : "AM";
  const hour12 = hour % 12 || 12;
  const [year, month, day] = iso.split("-");
  const dated = year === "2026" ? `${Number(month)}/${Number(day)}` : `${Number(month)}/${Number(day)}/${year}`;
  return `${dated} ${hour12}:${String(minute).padStart(2, "0")} ${suffix}`;
}

export function reachOutLabel(date) {
  const iso = parseDate(date);
  if (!iso) throw new PortalError("Reach out date must be YYYY-MM-DD or M/D/YYYY");
  const [year, month, day] = iso.split("-");
  return year === "2026" ? `${Number(month)}/${Number(day)}` : `${Number(month)}/${Number(day)}/${year}`;
}

export function setReachOutDate(state, personId, input) {
  const person = requirePerson(state, personId);
  const label = reachOutLabel(input.date);
  const sheetColumns = { ...person.sheetColumns, "Reach Out Date": label, Status: "Reach Out" };
  delete sheetColumns["Apt Date"];
  delete sheetColumns["Apt Place"];
  delete sheetColumns["Apt Notified"];
  return {
    ...state,
    people: state.people.map((item) => (item.id === personId ? { ...item, sheetColumns } : item)),
  };
}

function appointmentStatus(person, input) {
  if (appointmentPlace(input.place) === "Drive by") return "Drive by";
  const kind = String(input.kind || "").trim().toLowerCase();
  if (kind === "reschedule" || kind === "re-schedule") return "Re-Schedule";
  if (kind === "scheduled" || kind === "scheduled appt") return "Scheduled";
  if (rosterStatusKey(person.sheetColumns?.Status) === "reschedule") return "Re-Schedule";
  return "Scheduled";
}

export function setAppointment(state, personId, input) {
  const person = requirePerson(state, personId);
  const label = appointmentLabel(input.date, input.time);
  const place = appointmentPlace(input.place);
  if (!place) throw new PortalError("Choose Church, Home, or Driveby for the appointment");
  const previous = person.sheetColumns?.["Apt Date"] || "";
  const sheetColumns = { ...person.sheetColumns, "Apt Date": label, "Apt Place": place, Status: appointmentStatus(person, input) };
  delete sheetColumns["Reach Out Date"];
  if (label !== previous) delete sheetColumns["Apt Notified"];
  return {
    ...state,
    people: state.people.map((item) => (item.id === personId ? { ...item, sheetColumns } : item)),
  };
}

export function setPersonContact(state, personId, input) {
  const person = requirePerson(state, personId);
  const next = {};
  if (Object.hasOwn(input || {}, "phone")) next.phone = formatPhone(input.phone);
  if (Object.hasOwn(input || {}, "email")) next.email = String(input.email ?? "").trim();
  if (Object.hasOwn(input || {}, "notes")) next.notes = String(input.notes ?? "").trim();
  const columns = { ...(person.sheetColumns || {}) };
  let columnsChanged = false;
  if (Object.hasOwn(input || {}, "household")) {
    const value = String(input.household ?? "").trim();
    next.household = value;
    if (value) columns["Household Members"] = value;
    else delete columns["Household Members"];
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "name")) {
    const name = String(input.name ?? "").trim();
    if (!name) throw new PortalError("A name is required");
    next.displayName = friendlyBrotherName(name);
    columns.Brother = name;
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "assigned")) {
    const names = assignedNames(input.assigned);
    if (names.length) columns.Assigned = formatAssigned(names);
    else delete columns.Assigned;
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "address")) {
    const value = String(input.address ?? "").trim();
    if (value) columns.Address = value;
    else delete columns.Address;
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "companion")) {
    const value = String(input.companion ?? "").trim();
    if (value) columns.Companion = value;
    else delete columns.Companion;
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "meetingDate")) {
    const raw = input.meetingDate;
    if (raw && typeof raw === "object" && (raw.date || raw.time)) columns["Meeting Date"] = appointmentLabel(raw.date, raw.time);
    else delete columns["Meeting Date"];
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "response")) {
    const value = String(input.response ?? "").trim();
    if (value === "Responded" || value === "No response") columns.Response = value;
    else delete columns.Response;
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "temporaryCompanion")) {
    const value = String(input.temporaryCompanion ?? "").trim();
    if (value) columns["Temporary Companion"] = value;
    else delete columns["Temporary Companion"];
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "logVisit")) {
    const today = parseDate(input?.visitedOn) || localIsoDate();
    const scheduled = sheetDay(columns["Visit Date"]);
    const logged = scheduled && scheduled <= today ? scheduled : today;
    const label = visitLogLabel(logged);
    if (label) columns["Visited On"] = label;
    delete columns["Visit Date"];
    delete columns["Visit Notified"];
    delete columns["Temporary Companion"];
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "visitDate")) {
    const raw = input.visitDate;
    const previous = columns["Visit Date"] || "";
    const nextLabel = raw && typeof raw === "object" && (raw.date || raw.time) ? appointmentLabel(raw.date, raw.time) : "";
    const today = parseDate(input?.visitedOn) || localIsoDate();
    const previousDay = sheetDay(previous);
    const nextDay = nextLabel ? sheetDay(nextLabel) : "";
    if (previousDay && previousDay <= today && previousDay !== nextDay) {
      const existing = sheetDay(columns["Visited On"]);
      if (!existing || existing < previousDay) {
        const label = visitLogLabel(previousDay);
        if (label) columns["Visited On"] = label;
      }
    }
    if (nextLabel) columns["Visit Date"] = nextLabel;
    else delete columns["Visit Date"];
    if (nextLabel !== previous) delete columns["Visit Notified"];
    columnsChanged = true;
  }
  if (Object.hasOwn(input || {}, "priesthood")) {
    const value = String(input.priesthood ?? "").trim();
    if (value) columns.Priesthood = value;
    else delete columns.Priesthood;
    columnsChanged = true;
    if (person.group === "priests" || person.group === "teachers") {
      if (value === "Priest") next.group = "priests";
      else if (value === "Teacher") next.group = "teachers";
    }
  }
  if (columnsChanged) next.sheetColumns = columns;
  return {
    ...state,
    people: state.people.map((item) => (item.id === personId ? { ...item, ...next } : item)),
  };
}

export function recordMinisteringVisit(state, personId, input, deps = {}) {
  const person = requirePerson(state, personId);
  if (person.list === "youth" || person.group === "priests" || person.group === "teachers") {
    throw new PortalError("Choose a ministering brother");
  }
  const stated = String(input?.by ?? "").trim();
  const by = stated || formatAssigned(person.sheetColumns?.Assigned);
  if (!by) throw new PortalError("Choose who visited");
  const date = parseDate(input?.date);
  if (!date) throw new PortalError("Visit date must be YYYY-MM-DD or M/D/YYYY");
  const next = setPersonStatus(state, personId, "Visited", { visitedOn: date, statedOn: true, visitedBy: by });
  const time = String(input?.time ?? "").trim();
  if (!time) return next;
  const saved = requirePerson(next, personId);
  const sheetColumns = { ...saved.sheetColumns, "Apt Date": appointmentLabel(date, time) };
  const place = appointmentPlace(input?.place) || saved.sheetColumns?.["Apt Place"] || "";
  if (place) sheetColumns["Apt Place"] = place;
  return {
    ...next,
    people: next.people.map((item) => (item.id === personId ? { ...item, sheetColumns } : item)),
  };
}

export function setPersonStatus(state, personId, status, options = {}) {
  const person = requirePerson(state, personId);
  const sheetColumns = { ...person.sheetColumns };
  const currentKey = rosterStatusKey(sheetColumns.Status);
  const label = canonicalRosterStatus(status);
  const nextKey = rosterStatusKey(label);
  const hadMission = sheetColumns["On Mission"] === "Yes" || currentKey === "mission";
  let onMission = hadMission;
  if (Object.hasOwn(options, "mission")) onMission = Boolean(options.mission);
  if (nextKey === "mission") onMission = true;
  if (!label && !Object.hasOwn(options, "mission")) onMission = false;
  const keepVisit = nextKey === "mission" && currentKey !== "none" && currentKey !== "mission";
  if (!keepVisit) {
    if (label && nextKey !== "mission") sheetColumns.Status = label;
    else if (nextKey === "mission") sheetColumns.Status = "Mission";
    else delete sheetColumns.Status;
  }
  if (onMission) sheetColumns["On Mission"] = "Yes";
  else delete sheetColumns["On Mission"];
  if (!onMission && rosterStatusKey(sheetColumns.Status) === "mission") delete sheetColumns.Status;
  const nowVisited = nextKey === "visited" || nextKey === "reschedule_visited";
  const wasVisited = currentKey === "visited" || currentKey === "reschedule_visited";
  if (nowVisited && person.list === "youth") {
    delete sheetColumns["Temporary Companion"];
    if (!sheetDay(sheetColumns["Visited On"])) {
      const today = parseDate(options.visitedOn) || localIsoDate();
      const scheduled = sheetDay(sheetColumns["Visit Date"]);
      const logged = scheduled && scheduled <= today ? scheduled : today;
      const label = visitLogLabel(logged);
      if (label) sheetColumns["Visited On"] = label;
    }
  } else if (nowVisited) {
    const existing = sheetDay(sheetColumns["Visited On"]);
    const today = parseDate(options.visitedOn) || localIsoDate();
    if (options.statedOn) {
      const stated = visitLogLabel(today);
      if (!stated) throw new PortalError("Visit date must be YYYY-MM-DD or M/D/YYYY");
      sheetColumns["Visited On"] = stated;
      const visitor = String(options.visitedBy || "").trim();
      if (visitor) sheetColumns["Visited By"] = visitor;
    } else {
      const lapsed = Boolean(existing) && today >= addYearsIso(existing, 1);
      if (!wasVisited || !existing || lapsed) {
        const apt = sheetDay(sheetColumns["Apt Date"]);
        const logged = !wasVisited ? (apt || today) : (apt && existing && apt > existing ? apt : today);
        const loggedLabel = visitLogLabel(logged);
        if (loggedLabel) sheetColumns["Visited On"] = loggedLabel;
      }
    }
  }
  return {
    ...state,
    people: state.people.map((item) => (item.id === personId ? { ...item, sheetColumns } : item)),
  };
}

function foldRosterName(value) {
  return String(value ?? "")
    .replace(/\([^)]*\)/g, " ")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/\./g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function rosterNameKeys(value) {
  const raw = String(value ?? "").trim();
  const keys = new Set();
  const add = (item) => {
    const key = foldRosterName(item);
    if (key) keys.add(key);
  };
  add(raw);
  const comma = raw.indexOf(",");
  if (comma !== -1) add(`${raw.slice(comma + 1)} ${raw.slice(0, comma)}`);
  return keys;
}

function sameRosterName(left, right) {
  const keys = rosterNameKeys(left);
  for (const key of rosterNameKeys(right)) {
    if (keys.has(key)) return true;
  }
  return false;
}

function rosterName(person) {
  return String(person?.sheetColumns?.Brother || person?.displayName || "").trim();
}

export function alignYouthAssignments(state, input = {}, deps = {}) {
  const listed = [];
  for (const group of ["priests", "teachers"]) {
    for (const row of input?.[group] || []) {
      const name = String(row?.name || "").trim();
      if (!name) continue;
      listed.push({
        group,
        name,
        companion: String(row?.companion || "").trim(),
        families: (Array.isArray(row?.families) ? row.families : []).map((item) => String(item || "").trim()).filter(Boolean),
      });
    }
  }
  let next = state;
  for (const row of listed) {
    const existing = next.people.find((person) => (person.group === "priests" || person.group === "teachers") && sameRosterName(rosterName(person), row.name));
    if (!existing) {
      next = addPerson(next, {
        displayName: row.name,
        group: row.group,
        sheetColumns: { Brother: row.name, ...(row.companion ? { Companion: row.companion } : {}) },
      }, deps);
    } else {
      next = setPersonContact(next, existing.id, {
        priesthood: row.group === "teachers" ? "Teacher" : "Priest",
        companion: row.companion,
      });
    }
  }
  for (const row of listed) {
    const youth = next.people.find((person) => (person.group === "priests" || person.group === "teachers") && sameRosterName(rosterName(person), row.name));
    const youthName = rosterName(youth) || row.name;
    const assigned = row.companion ? [youthName, row.companion] : [youthName];
    for (const familyName of row.families) {
      const matches = next.people.filter((person) => person.list === "youth" && sameRosterName(rosterName(person), familyName));
      if (!matches.length) {
        next = addPerson(next, {
          displayName: familyName,
          list: "youth",
          sheetColumns: { Brother: familyName, Assigned: formatAssigned(assigned) },
        }, deps);
        continue;
      }
      for (const match of matches) next = setPersonContact(next, match.id, { assigned });
    }
  }
  const stale = [];
  for (const row of listed) {
    for (const person of next.people) {
      if (person.list !== "youth") continue;
      const assigned = assignedNames(person.sheetColumns?.Assigned);
      if (!sameRosterName(assigned[0], row.name)) continue;
      if (row.families.some((item) => sameRosterName(item, rosterName(person)))) continue;
      stale.push(person.id);
    }
  }
  for (const id of stale) next = removePerson(next, id);
  return next;
}

function commentPersonRecord(state, comment) {
  if (!comment) return null;
  if (comment.targetType === "person") return (state.people || []).find((person) => person.id === comment.targetId) || null;
  const visit = (state.visits || []).find((item) => item.id === comment.targetId);
  return visit ? (state.people || []).find((person) => person.id === visit.personId) || null : null;
}

function youthPerson(person) {
  return Boolean(person && (person.list === "youth" || person.group === "priests" || person.group === "teachers"));
}

export function youthMentionRoster(state) {
  const names = [];
  const add = (name) => {
    const text = String(name || "").trim();
    if (!text || names.some((item) => item.toLowerCase() === text.toLowerCase())) return;
    names.push(text);
  };
  for (const quorum of ["priests", "teachers"]) {
    for (const row of state?.youthLeadership?.[quorum] || []) add(row.name);
  }
  for (const person of state?.people || []) {
    if (!youthPerson(person)) continue;
    add(person.sheetColumns?.Brother || person.displayName);
  }
  return names.map((name) => ({ name }));
}

function commentServesYouth(state, comment) {
  if (comment?.quorum === "youth") return true;
  if (!youthPerson(commentPersonRecord(state, comment))) return false;
  return mentionedMembers(comment.body, youthMentionRoster(state)).length > 0;
}

function mentionRoster(state, youth) {
  if (!youth) return activePresidency(state);
  const seen = new Set();
  return [...youthMentionRoster(state), ...activePresidency(state)].filter((member) => {
    const key = String(member?.name || "").trim().toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

export function mentionedMembers(body, presidency) {
  const members = (presidency || []).filter((member) => String(member?.name ?? "").trim());
  const text = String(body ?? "");
  const found = new Set();
  const names = members.map((member) => member.name).sort((a, b) => b.length - a.length);
  for (const name of names) {
    if (text.includes(`@${name}`)) found.add(name);
  }
  for (const match of text.matchAll(/@([A-Za-z][A-Za-z'-]*)/g)) {
    const token = match[1].toLowerCase();
    const hits = members.filter((member) => member.name.toLowerCase().split(/\s+/)[0] === token);
    if (hits.length === 1) found.add(hits[0].name);
  }
  return [...found];
}

export function openMessages(state, quorum = "elders") {
  const wantYouth = quorum === "youth";
  const roster = mentionRoster(state, wantYouth);
  const comments = state?.comments || [];
  const answered = new Set(comments.map((comment) => comment.parentId).filter(Boolean));
  return comments
    .filter((comment) => commentServesYouth(state, comment) === wantYouth && !comment.resolvedAt && !answered.has(comment.id) && mentionedMembers(comment.body, roster).length > 0)
    .slice()
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)));
}

function commentTarget(state, input) {
  let targetType = input.targetType;
  let targetId = input.targetId;
  let parentId = String(input.parentId ?? "").trim();
  if (parentId) {
    const parent = state.comments.find((comment) => comment.id === parentId);
    if (!parent) throw new PortalError("Message not found", 404);
    targetType = parent.targetType;
    targetId = parent.targetId;
  }
  if (targetType !== "person" && targetType !== "visit") throw new PortalError("Comment on a person or a visit");
  if (targetType === "person") requirePerson(state, targetId);
  if (targetType === "visit" && !state.visits.some((visit) => visit.id === targetId)) {
    throw new PortalError("Visit not found", 404);
  }
  return { targetType, targetId, parentId };
}

export function addComment(state, input, deps = {}) {
  const { id, now } = stamp(deps);
  const { targetType, targetId, parentId } = commentTarget(state, input);
  const authorName = String(input.authorName ?? "").trim();
  const body = String(input.body ?? "").trim();
  if (!body) throw new PortalError("Comment is empty");
  const comment = {
    id: id("cmt"),
    targetType,
    targetId,
    parentId,
    authorName,
    body,
    createdAt: now(),
    resolvedAt: "",
  };
  if (input.quorum === "youth") comment.quorum = "youth";
  return { ...state, comments: [...state.comments, comment] };
}

export function updateComment(state, commentId, input, deps = {}) {
  const { now } = stamp(deps);
  const body = String(input.body ?? "").trim();
  if (!body) throw new PortalError("Comment is empty");
  const index = state.comments.findIndex((comment) => comment.id === commentId);
  if (index < 0) throw new PortalError("Comment not found", 404);
  const comments = state.comments.slice();
  comments[index] = { ...comments[index], body, updatedAt: now() };
  return { ...state, comments };
}

export function resolveComment(state, commentId, deps = {}) {
  const { now } = stamp(deps);
  const index = state.comments.findIndex((comment) => comment.id === commentId);
  if (index < 0) throw new PortalError("Comment not found", 404);
  const comments = state.comments.slice();
  comments[index] = { ...comments[index], resolvedAt: now() };
  return { ...state, comments };
}

export function deleteComment(state, commentId) {
  if (!state.comments.some((comment) => comment.id === commentId)) throw new PortalError("Comment not found", 404);
  const drop = new Set([commentId]);
  let grew = true;
  while (grew) {
    grew = false;
    for (const comment of state.comments) {
      if (comment.parentId && drop.has(comment.parentId) && !drop.has(comment.id)) {
        drop.add(comment.id);
        grew = true;
      }
    }
  }
  return { ...state, comments: state.comments.filter((comment) => !drop.has(comment.id)) };
}

function sheetColumns(headers, row, mapping) {
  const columns = {};
  for (const header of headers) {
    const value = String(row[header] ?? "").trim();
    if (!value) continue;
    columns[header] = value;
  }
  return columns;
}

function mappedValue(row, mapping, field) {
  const header = mapping?.[field];
  if (!header) return "";
  return String(row[header] ?? "").trim();
}

export function previewImport(csvResult) {
  const { headers, rows } = csvResult;
  return {
    headers,
    rowCount: rows.length,
    suggestedMapping: suggestMapping(headers),
    privateHeaders: headers.filter((header) => isPrivateHeader(header)),
    nonEmptyCounts: columnCounts(headers, rows),
  };
}

export function importRows(state, { fileName, headers, rows, mapping, kind, defaultChannel }, deps = {}) {
  const { id, now } = stamp(deps);
  const resolvedMapping = { ...suggestMapping(headers), ...(mapping || {}) };
  if (!resolvedMapping.name) throw new PortalError("Choose which column is the person's name");
  const timestamp = now();
  let imported = 0;
  const skipped = [];

  if (kind === "outreach") {
    const attempts = [];
    const people = [...state.people];
    rows.forEach((row, index) => {
      const displayName = mappedValue(row, resolvedMapping, "name");
      if (!displayName) {
        skipped.push({ row: index + 2, reason: "missing name" });
        return;
      }
      const status = normalizeStatus(mappedValue(row, resolvedMapping, "status"));
      const channel = normalizeChannel(mappedValue(row, resolvedMapping, "channel")) || normalizeChannel(defaultChannel);
      const date = parseDate(mappedValue(row, resolvedMapping, "date"));
      if (status !== "not_contacted") {
        if (!CHANNELS.includes(channel)) {
          skipped.push({ row: index + 2, reason: "missing channel" });
          return;
        }
        if (!date) {
          skipped.push({ row: index + 2, reason: "unparsed date" });
          return;
        }
      }
      let person = people.find((item) => item.displayName.toLowerCase() === displayName.toLowerCase());
      if (!person) {
        person = {
          id: id("per"),
          displayName,
          phone: "",
          email: "",
          household: "",
          notes: "",
          sheetColumns: sheetColumns(headers, row, resolvedMapping),
          createdAt: timestamp,
          updatedAt: timestamp,
        };
        people.push(person);
      }
      if (status !== "not_contacted") {
        attempts.push({
          id: id("out"),
          personId: person.id,
          channel,
          date,
          status: status || "contacted",
          notes: mappedValue(row, resolvedMapping, "notes"),
          sheetColumns: sheetColumns(headers, row, resolvedMapping),
          createdAt: timestamp,
        });
      }
      imported += 1;
    });
    return {
      state: {
        ...state,
        people,
        outreachAttempts: [...state.outreachAttempts, ...attempts],
        importMeta: importMeta({ fileName, headers, rows, mapping: resolvedMapping, kind, imported, skipped, timestamp }),
      },
      imported,
      skipped,
    };
  }

  if (kind !== "people") throw new PortalError("Import rows as people or outreach attempts");

  const people = [];
  const attempts = [];
  rows.forEach((row, index) => {
    const displayName = mappedValue(row, resolvedMapping, "name");
    if (!displayName) {
      skipped.push({ row: index + 2, reason: "missing name" });
      return;
    }
    const person = {
      id: id("per"),
      displayName,
      phone: formatPhone(mappedValue(row, resolvedMapping, "phone")),
      email: mappedValue(row, resolvedMapping, "email"),
      household: mappedValue(row, resolvedMapping, "household"),
      notes: mappedValue(row, resolvedMapping, "notes"),
      sheetColumns: sheetColumns(headers, row, resolvedMapping),
      createdAt: timestamp,
      updatedAt: timestamp,
    };
    people.push(person);
    imported += 1;

    const status = normalizeStatus(mappedValue(row, resolvedMapping, "status"));
    const channel = normalizeChannel(mappedValue(row, resolvedMapping, "channel")) || normalizeChannel(defaultChannel);
    const date = parseDate(mappedValue(row, resolvedMapping, "date"));
    if (channel && date && status && status !== "not_contacted") {
      attempts.push({
        id: id("out"),
        personId: person.id,
        channel,
        date,
        status,
        notes: mappedValue(row, resolvedMapping, "notes"),
        sheetColumns: person.sheetColumns,
        createdAt: timestamp,
      });
    }
  });

  return {
    state: {
      ...state,
      people: [...state.people, ...people],
      outreachAttempts: [...state.outreachAttempts, ...attempts],
      importMeta: importMeta({ fileName, headers, rows, mapping: resolvedMapping, kind, imported, skipped, timestamp }),
    },
    imported,
    skipped,
  };
}

function importMeta({ fileName, headers, rows, mapping, kind, imported, skipped, timestamp }) {
  return {
    fileName: fileName || "upload.csv",
    importedAt: timestamp,
    headers,
    rowCount: rows.length,
    imported,
    skipped: skipped.length,
    kind,
    mapping,
  };
}
