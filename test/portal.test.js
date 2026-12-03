import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { mkdtemp, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import test from "node:test";
import { parseCsv } from "../lib/csv.js";
import { suggestMapping } from "../lib/fields.js";
import {
  CALENDAR_NAME,
  PRESIDENCY,
  activePresidency,
  addComment,
  mentionedMembers,
  openMessages,
  deleteComment,
  resolveComment,
  updateComment,
  emptyState,
  importRows,
  logOutreach,
  removeOutreach,
  updateOutreach,
  spokenLastName,
  textOutreachDraft,
  textMessageHref,
  setAppointment,
  setReachOutDate,
  setPersonContact,
  recordMinisteringVisit,
  setPersonStatus,
  setPresidency,
  setYouthLeadership,
  addPerson,
  alignYouthAssignments,
  removePerson,
  personOutreachStatus,
  previewImport,
  presentState,
  markVisitNotified,
  scheduleVisit,
  setVisitStatus,
  slotsForMonth,
} from "../lib/model.js";
import { addDirectoryMember, addDirectoryVisit, addMinistryPerson, addTemporaryVisit, applyDirectory, applyMinisteringGroups, assignDirectoryHousehold, assignTemporaryHousehold, completeTemporaryVisit, directoryAddressKey, findDirectoryRecord, logConsistentVisit, mergeDirectoryByAddress, moveDirectoryPerson, parseDirectory, removeDirectoryMember, removeDirectoryVisit, removeMinistryPerson, removeTemporaryHousehold, scheduleConsistentVisit, scheduleDirectoryTemporaryVisit, scheduleTemporaryVisit, setDirectoryCompanion, setDirectoryMan, setTemporaryCompanion, setTemporaryFamily, setYouthDay, setYouthHome, syncDirectoryMen, updateDirectoryHousehold } from "../lib/directory.js";
import { brotherSheetToState, calendarMarks, canonicalRosterStatus, isArchiveStatus, rosterStatusKey } from "../lib/roster.js";
import { compareAppointments } from "../public/appointment-order.js";
import { reminderMessage } from "../public/reminder.js";
import { emailAllowed, parseAllowlist } from "../lib/allowlist.js";
import { createStore } from "../lib/store.js";
import { stateFromRecord } from "../lib/cloud-store.js";
import { completeLeaderOuting, removeLeaderOuting, scheduleLeaderOuting, scheduleMinisterOuting } from "../lib/leader-outings.js";
import { PortalError } from "../lib/model.js";
import { createPortalHandler, createPortalServer } from "../server.js";

function deps() {
  let n = 0;
  return {
    id: (prefix) => `${prefix}_${++n}`,
    now: () => "2026-09-29T12:00:00.000Z",
  };
}

test("September 2026 exposes Wednesday quarters and Sunday church windows", () => {
  const slots = slotsForMonth("2026-09", []);
  const wednesdays = ["2026-09-02", "2026-09-09", "2026-09-16", "2026-09-23", "2026-09-30"];
  const sundays = ["2026-09-06", "2026-09-13", "2026-09-20", "2026-09-27"];
  assert.deepEqual([...new Set(slots.filter((slot) => slot.dayType === "wednesday").map((slot) => slot.date))], wednesdays);
  assert.deepEqual([...new Set(slots.filter((slot) => slot.dayType === "sunday").map((slot) => slot.date))], sundays);
  assert.deepEqual(
    slots.filter((slot) => slot.date === "2026-09-02").map((slot) => slot.label),
    ["7:00 pm", "7:15 pm", "7:30 pm", "7:45 pm"],
  );
  assert.deepEqual(
    slots.filter((slot) => slot.date === "2026-09-06").map((slot) => slot.label),
    ["Before church", "After church"],
  );
  assert.equal(slots.length, wednesdays.length * 4 + sundays.length * 2);
  assert.equal(slots.every((slot) => slot.status === "open"), true);
});

test("scheduling records the reply channel and the Elders Quorum calendar audience", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = scheduleVisit(state, {
    personId: "per_1",
    replyChannel: "text",
    replyDate: "2026-09-29",
    date: "2026-09-30",
    slotKey: "wed-1915",
    notes: "Can meet after the opening prayer window",
  }, deps());

  const visit = state.visits[0];
  assert.equal(visit.replyChannel, "text");
  assert.equal(visit.slotLabel, "7:15 pm");
  assert.equal(visit.calendar.name, CALENDAR_NAME);
  assert.equal(visit.calendar.externalEventId, null);
  assert.deepEqual(visit.calendar.intendedFor, PRESIDENCY);
  assert.equal(state.outreachAttempts[0].status, "replied");
  assert.equal(slotsForMonth("2026-09", state.visits).find((slot) => slot.id === "2026-09-30:wed-1915").status, "scheduled");
  assert.throws(() => scheduleVisit(state, {
    personId: "per_1",
    replyChannel: "phone",
    date: "2026-09-30",
    slotKey: "wed-1915",
  }, deps()), /already taken/);

  state = setVisitStatus(state, visit.id, "cancelled");
  assert.equal(slotsForMonth("2026-09", state.visits).find((slot) => slot.id === "2026-09-30:wed-1915").status, "open");
  assert.equal(personOutreachStatus("per_1", state.outreachAttempts, state.visits), "replied");
});

test("an appointment is a date and time that marks the brother scheduled", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  assert.throws(() => setAppointment(state, "per_1", { date: "2026-10-21", time: "19:00" }), /Church, Home, or Driveby/);
  state = setAppointment(state, "per_1", { date: "2026-10-21", time: "19:00", place: "church" });
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/21 7:00 PM");
  assert.equal(state.people[0].sheetColumns["Apt Place"], "Church");
  assert.equal(state.people[0].sheetColumns.Status, "Scheduled");
  const view = presentState(state, "2026-10");
  assert.equal(view.people[0].appointment, "10/21 7:00 PM");
  assert.equal(view.people[0].appointmentPlace, "Church");
  assert.equal(view.people[0].rosterStatusKey, "scheduled");
  assert.deepEqual(view.calendarMarks["2026-10-21"], { kinds: ["scheduled"], people: ["per_1"] });
  state = setAppointment(state, "per_1", { date: "2026-10-21", time: "12:30", place: "home" });
  assert.equal(state.people[0].sheetColumns["Apt Place"], "Home");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/21 12:30 PM");
  state = setAppointment(state, "per_1", { date: "2026-10-21", time: "00:00", place: "church" });
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/21 12:00 AM");
  state = setAppointment(state, "per_1", { date: "10/21/2027", time: "19:00", place: "church" });
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/21/2027 7:00 PM");
  assert.deepEqual(presentState(state, "2027-10").calendarMarks["2027-10-21"], { kinds: ["scheduled"], people: ["per_1"] });
  assert.equal(presentState(state, "2026-10").calendarMarks["2026-10-21"], undefined);
  assert.throws(() => setAppointment(state, "per_1", { date: "2026-10-21", time: "7pm" }), /HH:MM/);
  state = setPersonStatus(state, "per_1", "Re-Schedule");
  assert.deepEqual(presentState(state, "2027-10").calendarMarks["2027-10-21"], { kinds: ["reschedule"], people: ["per_1"] });
  state = setAppointment(state, "per_1", { date: "2026-10-20", time: "22:50", place: "home" });
  assert.equal(state.people[0].sheetColumns.Status, "Re-Schedule");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/20 10:50 PM");
  assert.deepEqual(presentState(state, "2026-10").calendarMarks["2026-10-20"], { kinds: ["reschedule"], people: ["per_1"] });
  state = setReachOutDate(state, "per_1", { date: "2026-11-02" });
  assert.equal(state.people[0].sheetColumns.Status, "Reach Out");
  assert.equal(state.people[0].sheetColumns["Reach Out Date"], "11/2");
  assert.equal(state.people[0].sheetColumns["Apt Date"], undefined);
  assert.equal(state.people[0].sheetColumns["Apt Place"], undefined);
  assert.equal(presentState(state, "2026-10").calendarMarks["2026-10-20"], undefined);
  state = setAppointment(state, "per_1", { date: "2026-11-03", time: "19:00", kind: "scheduled", place: "church" });
  assert.equal(state.people[0].sheetColumns.Status, "Scheduled");
  assert.equal(state.people[0].sheetColumns["Reach Out Date"], undefined);
  state = setAppointment(state, "per_1", { date: "2026-11-04", time: "18:00", kind: "reschedule", place: "home" });
  assert.equal(state.people[0].sheetColumns.Status, "Re-Schedule");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "11/4 6:00 PM");
  state = setAppointment(state, "per_1", { date: "2026-11-05", time: "18:30", kind: "scheduled", place: "drive-by" });
  assert.equal(state.people[0].sheetColumns["Apt Place"], "Drive by");
  assert.equal(state.people[0].sheetColumns.Status, "Drive by");
  const driveBy = presentState(state, "2026-11");
  assert.equal(driveBy.people[0].appointmentPlace, "Drive by");
  assert.equal(driveBy.people[0].rosterStatusKey, "driveby");
  assert.deepEqual(driveBy.calendarMarks["2026-11-05"], { kinds: ["driveby"], people: ["per_1"] });
  state = setPersonStatus(state, "per_1", "Visited", { visitedOn: "2026-11-29" });
  const visited = presentState(state, "2026-11");
  assert.equal(visited.people[0].sheetColumns.Status, "Visited");
  assert.equal(visited.people[0].rosterStatusKey, "visited");
  assert.equal(visited.calendarMarks["2026-11-05"], undefined);
});

test("scheduled cards order from the earliest appointment to the latest", () => {
  const cards = [
    { name: "Maxfield", appointment: "12/6 1:00 PM" },
    { name: "Myhoob", appointment: "12/6 2:00 PM" },
    { name: "Smith", appointment: "12/2 7:00 PM" },
    { name: "Pain", appointment: "12/6 1:30 PM" },
    { name: "Open", appointment: "" },
    { name: "Meiners", appointment: "12/6 12:45 PM" },
  ];
  cards.sort((a, b) => compareAppointments(a.appointment, b.appointment) || a.name.localeCompare(b.name));
  assert.deepEqual(cards.map((card) => card.name), ["Smith", "Meiners", "Maxfield", "Pain", "Myhoob", "Open"]);
  assert.ok(compareAppointments("12/6 12:45 PM", "12/6 1:00 PM") < 0);
  assert.ok(compareAppointments("12/6 1:00 PM", "12/6 1:30 PM") < 0);
  assert.ok(compareAppointments("12/6 1:30 PM", "12/6 2:00 PM") < 0);
  assert.ok(compareAppointments("10/21 12:00 AM", "10/21 12:30 PM") < 0);
  assert.ok(compareAppointments("10/21 12:30 PM", "10/21 7:00 PM") < 0);
  assert.ok(compareAppointments("10/21 7:00 PM", "10/21/2027 7:00 PM") < 0);
  assert.ok(compareAppointments("12/6 2:00 PM", "") < 0);
});

test("a reach out needs a date and marks that calendar day", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = setReachOutDate(state, "per_1", { date: "2026-10-05" });
  assert.equal(state.people[0].sheetColumns["Reach Out Date"], "10/5");
  assert.equal(state.people[0].sheetColumns.Status, "Reach Out");
  const view = presentState(state, "2026-10");
  assert.equal(view.people[0].reachOutDate, "10/5");
  assert.equal(view.people[0].rosterStatusKey, "reach_out");
  assert.deepEqual(view.calendarMarks["2026-10-05"], { kinds: ["reach_out"], people: ["per_1"] });
  state = setReachOutDate(state, "per_1", { date: "10/5/2027" });
  assert.equal(state.people[0].sheetColumns["Reach Out Date"], "10/5/2027");
  assert.deepEqual(presentState(state, "2027-10").calendarMarks["2027-10-05"], { kinds: ["reach_out"], people: ["per_1"] });
  state = setPersonStatus(state, "per_1", "Visited");
  assert.equal(presentState(state, "2027-10").calendarMarks["2027-10-05"], undefined);
  assert.throws(() => setReachOutDate(state, "per_1", { date: "soon" }), /Reach out date/);
});

test("a phone number and email can be saved on a person", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "Drive by and knock", sheetColumns: { Brother: "Example, Ada" }, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = setPersonContact(state, "per_1", { phone: " 555-0100 ", email: "ada@example.com" });
  assert.equal(state.people[0].phone, "555-0100");
  assert.equal(state.people[0].email, "ada@example.com");
  assert.equal(state.people[0].notes, "Drive by and knock");
  const hidden = presentState(state, "2026-09");
  assert.equal(hidden.people[0].phone, "");
  assert.equal(hidden.people[0].email, "");
  assert.equal(hidden.people[0].phoneOnFile, true);
  assert.equal(hidden.people[0].emailOnFile, true);
  const shown = presentState(state, "2026-09", { includePrivate: true });
  assert.equal(shown.people[0].phone, "555-0100");
  assert.equal(shown.people[0].email, "ada@example.com");
  state = setPersonContact(state, "per_1", { phone: " ", email: "" });
  assert.equal(state.people[0].phone, "");
  assert.equal(state.people[0].email, "");
  assert.equal(state.people[0].notes, "Drive by and knock");
  state = setPersonContact(state, "per_1", { notes: "  Knock first  " });
  assert.equal(state.people[0].notes, "Knock first");
  assert.equal(state.people[0].phone, "");
  state = setPersonContact(state, "per_1", { priesthood: "High Priest", age: " 46 ", birthday: "26 Jun 1979" });
  assert.equal(state.people[0].sheetColumns.Priesthood, "High Priest");
  assert.equal(state.people[0].sheetColumns.Age, undefined);
  assert.equal(state.people[0].sheetColumns.Birthday, undefined);
  assert.equal(state.people[0].notes, "Knock first");
  state.people[0].sheetColumns = { ...state.people[0].sheetColumns, Age: "46", Birthday: "06/26/1979" };
  const profile = presentState(state, "2026-09", { includePrivate: true });
  assert.equal(profile.people[0].priesthood, "High Priest");
  assert.equal(profile.people[0].age, undefined);
  assert.equal(profile.people[0].birthday, undefined);
  assert.equal(profile.people[0].sheetColumns.Age, undefined);
  assert.equal(profile.people[0].sheetColumns.Birthday, undefined);
  assert.equal(JSON.stringify(profile).includes("06/26/1979"), false);
  state = setPersonContact(state, "per_1", { priesthood: "" });
  assert.equal(state.people[0].sheetColumns.Priesthood, undefined);
  assert.equal(state.people[0].sheetColumns.Age, "46");
  state = setPersonContact(state, "per_1", { name: " Sample, Bea " });
  assert.equal(state.people[0].sheetColumns.Brother, "Sample, Bea");
  assert.equal(state.people[0].displayName, "Bea Sample");
  assert.equal(presentState(state, "2026-09").people[0].sheetName, "Sample, Bea");
  assert.equal(state.people[0].notes, "Knock first");
  assert.throws(() => setPersonContact(state, "per_1", { name: "  " }), /name is required/);
  state = setPersonContact(state, "per_1", { assigned: [" Ada Example ", "Bea Sample", "Cal Fixture"] });
  assert.equal(state.people[0].sheetColumns.Assigned, "Ada Example, Bea Sample");
  assert.deepEqual(presentState(state, "2026-09").people[0].assigned, ["Ada Example", "Bea Sample"]);
  assert.equal(state.people[0].phone, "");
  state = setPersonContact(state, "per_1", { assigned: ["Ada, Example", "Bea, Sample"] });
  assert.equal(state.people[0].sheetColumns.Assigned, "Ada, Example | Bea, Sample");
  assert.deepEqual(presentState(state, "2026-09").people[0].assigned, ["Ada, Example", "Bea, Sample"]);
  state = setPersonContact(state, "per_1", { assigned: ["Ada, Example"] });
  assert.equal(state.people[0].sheetColumns.Assigned, "Ada, Example");
  assert.deepEqual(presentState(state, "2026-09").people[0].assigned, ["Ada, Example"]);
  state = setPersonContact(state, "per_1", { assigned: ["Ada Example", "Ada Example"] });
  assert.equal(state.people[0].sheetColumns.Assigned, "Ada Example");
  state = setPersonContact(state, "per_1", { assigned: [] });
  assert.equal(state.people[0].sheetColumns.Assigned, undefined);
  state = setPersonContact(state, "per_1", { companion: " Companion " });
  assert.equal(state.people[0].sheetColumns.Companion, "Companion");
  state = setPersonContact(state, "per_1", { companion: "" });
  assert.equal(state.people[0].sheetColumns.Companion, undefined);
});

test("moved, mission, do not contact, not interested, no contact info, no response, declined, and visited are archive statuses", () => {
  for (const label of ["Moved", "Mission", "Do Not Contact", "Not Interested", "No Contact Info", "No Response", "Declined", "Visited"]) {
    assert.equal(isArchiveStatus(label), true);
    assert.equal(canonicalRosterStatus(label), label);
  }
  assert.equal(isArchiveStatus("Reach Out"), false);
  assert.equal(isArchiveStatus("Re-Schedule"), false);
  assert.equal(isArchiveStatus("Scheduled"), false);
  assert.equal(rosterStatusKey("Re-Schedule, Visited"), "visited");
  assert.equal(isArchiveStatus("Re-Schedule, Visited"), true);
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = setPersonStatus(state, "per_1", "Mission");
  assert.equal(state.people[0].sheetColumns.Status, "Mission");
  assert.equal(presentState(state, "2026-09").people[0].rosterStatusKey, "mission");
  assert.equal(presentState(state, "2026-09").people[0].onMission, true);
  state = setPersonStatus(state, "per_1", "Visited");
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["On Mission"], "Yes");
  const both = presentState(state, "2026-09").people[0];
  assert.equal(both.rosterStatusKey, "visited");
  assert.equal(both.onMission, true);
  state = setPersonStatus(state, "per_1", "Visited", { mission: false });
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["On Mission"], undefined);
  assert.equal(presentState(state, "2026-09").people[0].onMission, false);
});

test("comments attach to a person or a visit", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = scheduleVisit(state, { personId: "per_1", replyChannel: "email", date: "2026-09-06", slotKey: "sun-before" }, deps());
  state = addComment(state, { targetType: "person", targetId: "per_1", authorName: "Tyler Sanders", body: "I can host." }, deps());
  state = addComment(state, { targetType: "visit", targetId: state.visits[0].id, authorName: "Brad Conger", body: "I will be there after church." }, deps());
  assert.equal(state.comments.length, 2);
  state = addComment(state, { targetType: "person", targetId: "per_1", body: "See @Tyler Sanders" }, deps());
  assert.equal(state.comments[2].authorName, "");
  assert.equal(state.comments[2].body, "See @Tyler Sanders");
  state = setPersonStatus(state, "per_1", "Reach Out");
  assert.equal(state.people[0].sheetColumns.Status, "Reach Out");
  state = setPersonStatus(state, "per_1", "");
  assert.equal(state.people[0].sheetColumns.Status, undefined);
  assert.throws(() => addComment(state, { targetType: "person", targetId: "missing", authorName: "Josh Owens", body: "Hello" }, deps()), /not found/);
});

test("a mention needs a response or a resolve, and a comment can be corrected", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "555-0100", email: "ada@example.com", household: "", notes: "", sheetColumns: { Brother: "Example, Ada" }, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  assert.deepEqual(mentionedMembers("@Tyler How many?", activePresidency(state)), ["Tyler Sanders"]);
  state = addComment(state, { targetType: "person", targetId: "per_1", body: "@Tyler How many?" }, deps());
  const question = state.comments[0];
  assert.equal(openMessages(state).length, 1);
  state = updateComment(state, question.id, { body: "@Tyler Sanders How many June bugs?" }, deps());
  assert.equal(state.comments[0].body, "@Tyler Sanders How many June bugs?");
  assert.equal(openMessages(state)[0].id, question.id);

  let view = presentState(state, "2026-09");
  assert.equal(view.openMessages.length, 1);
  assert.equal(view.openMessages[0].personName, "Example, Ada");
  assert.equal(view.openMessages[0].mentions[0], "Tyler Sanders");
  assert.equal(JSON.stringify(view.openMessages).includes("555-0100"), false);
  assert.equal(JSON.stringify(view.openMessages).includes("ada@example.com"), false);

  state = addComment(state, { parentId: question.id, body: "Plenty." }, deps());
  assert.equal(openMessages(state).length, 0);

  state = addComment(state, { targetType: "person", targetId: "per_1", body: "@Josh Owens Can you check?" }, deps());
  state = resolveComment(state, state.comments[2].id, deps());
  assert.equal(openMessages(state).length, 0);
  view = presentState(state, "2026-09");
  assert.equal(view.openMessages.length, 0);
  assert.equal(view.youthOpenMessages.length, 0);
  state = addComment(state, { targetType: "person", targetId: "per_1", body: "@Tyler youth", quorum: "youth" }, { id: (prefix) => `${prefix}_youth`, now: () => "2026-09-30T12:00:00.000Z" });
  view = presentState(state, "2026-09");
  assert.equal(view.openMessages.length, 0);
  assert.equal(view.youthOpenMessages.length, 1);

  const clock = deps();
  let threaded = { ...emptyState(), people: state.people };
  threaded = addComment(threaded, { targetType: "person", targetId: "per_1", body: "@Tyler question" }, clock);
  threaded = addComment(threaded, { parentId: threaded.comments[0].id, body: "Answer" }, clock);
  threaded = addComment(threaded, { targetType: "person", targetId: "per_1", body: "Keep me" }, clock);
  threaded = deleteComment(threaded, threaded.comments[0].id);
  assert.deepEqual(threaded.comments.map((comment) => comment.body), ["Keep me"]);
});

test("a youth comment counts for the priest or teacher it names", () => {
  let state = setYouthLeadership(emptyState(), {
    priests: [{ name: "Andy Example" }],
    teachers: [{ name: "Sam Example" }],
  });
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Example Family", phone: "", email: "", household: "", notes: "", list: "youth", sheetColumns: { Brother: "Example Family" }, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = addComment(state, { targetType: "person", targetId: "per_1", body: "@Andy Example please visit", quorum: "youth" }, deps());
  const view = presentState(state, "2026-09");
  assert.equal(view.youthOpenMessages.length, 1);
  assert.equal(view.youthOpenMessages[0].mentions.includes("Andy Example"), true);
  assert.equal(view.youthOpenMessages[0].mentions.includes("Sam Example"), false);
  assert.equal(view.openMessages.length, 0);
});

test("one comment naming two presidency members counts for each of them", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  state = addComment(state, { targetType: "person", targetId: "per_1", body: "@Tyler Sanders @Brad Conger Requesting a blessing" }, deps());
  const view = presentState(state, "2026-09");
  assert.equal(view.openMessages.length, 1);
  assert.equal(view.openMessages[0].mentions.includes("Tyler Sanders"), true);
  assert.equal(view.openMessages[0].mentions.includes("Brad Conger"), true);
  assert.equal(view.openMessages[0].mentions.includes("Mark Lillenberg"), false);
});

test("csv import keeps extra columns and does not invent blank rows", () => {
  const csv = [
    "Name,Phone,Email,Calling,Notes",
    `"Ada Example","CONTACT-TOKEN-PHONE","ada@example.com","Teacher","Left a message"`,
    ",,,,",
    "Bea Example,,,Secretary,",
  ].join("\n");
  const parsed = parseCsv(csv);
  assert.deepEqual(suggestMapping(parsed.headers).name, "Name");
  const preview = previewImport(parsed);
  assert.equal(preview.rowCount, 2);
  assert.equal(JSON.stringify(preview).includes("CONTACT-TOKEN-PHONE"), false);
  assert.equal(JSON.stringify(preview).includes("ada@example.com"), false);
  assert.deepEqual(preview.privateHeaders, ["Phone", "Email"]);
  assert.equal(preview.nonEmptyCounts.Calling, 2);

  const imported = importRows(emptyState(), {
    fileName: "outreach.csv",
    headers: parsed.headers,
    rows: parsed.rows,
    kind: "people",
    mapping: preview.suggestedMapping,
  }, deps());
  assert.equal(imported.imported, 2);
  assert.equal(imported.skipped.length, 0);
  assert.equal(imported.state.people[0].sheetColumns.Calling, "Teacher");
  assert.equal(imported.state.people[1].displayName, "Bea Example");
  assert.equal(imported.state.people[1].phone, "");

  const view = presentState(imported.state, "2026-09");
  assert.equal(JSON.stringify(view).includes("CONTACT-TOKEN-PHONE"), false);
  assert.equal(view.people[0].phoneOnFile, true);
  assert.equal(view.people[0].privateColumns.includes("Phone"), true);
  const revealed = presentState(imported.state, "2026-09", { includePrivate: true });
  assert.equal(revealed.people[0].phone, "CONTACT-TOKEN-PHONE");
});

test("a Not Contacted row stays in the not-contacted list", () => {
  const parsed = parseCsv("Name,Channel,Date,Status\nAda Example,Text,9/1/2026,Not Contacted\nBea Example,Text,9/2/2026,Contacted\n");
  const imported = importRows(emptyState(), {
    headers: parsed.headers,
    rows: parsed.rows,
    kind: "people",
    mapping: suggestMapping(parsed.headers),
  }, deps());
  const view = presentState(imported.state, "2026-09");
  const ada = view.people.find((person) => person.displayName === "Ada Example");
  const bea = view.people.find((person) => person.displayName === "Bea Example");
  assert.equal(ada.outreachStatus, "not_contacted");
  assert.equal(bea.outreachStatus, "awaiting_reply");
  assert.equal(imported.state.outreachAttempts.filter((attempt) => attempt.personId === ada.id).length, 0);

  const createdAt = "2026-09-01T00:00:00.000Z";
  const legacyPerson = {
    id: "per_legacy",
    displayName: "Legacy Example",
    phone: "",
    email: "",
    household: "",
    notes: "",
    sheetColumns: { Status: "Not Contacted" },
    createdAt,
    updatedAt: createdAt,
  };
  const legacyAttempts = [{
    id: "out_legacy",
    personId: legacyPerson.id,
    channel: "text",
    date: "2026-09-01",
    status: "contacted",
    notes: "",
    sheetColumns: {},
    createdAt,
  }];
  assert.equal(personOutreachStatus(legacyPerson.id, legacyAttempts, [], legacyPerson), "not_contacted");
});

test("a people row with a channel and date also becomes an outreach attempt", () => {
  const parsed = parseCsv("Name,Channel,Date,Status\nAda Example,Text,9/2/2026,No reply\n");
  const imported = importRows(emptyState(), {
    headers: parsed.headers,
    rows: parsed.rows,
    kind: "people",
    mapping: suggestMapping(parsed.headers),
  }, deps());
  assert.equal(imported.state.outreachAttempts[0].channel, "text");
  assert.equal(imported.state.outreachAttempts[0].date, "2026-09-02");
  assert.equal(imported.state.outreachAttempts[0].status, "no_reply");
  assert.equal(personOutreachStatus(imported.state.people[0].id, imported.state.outreachAttempts, []), "awaiting_reply");
});

test("a brother sheet keeps names filterable and hides contact details", () => {
  const sheet = [
    "Brother\tApt Date\tNOTES\tStatus\tPriesthood\tAge\tBirthday\tPhone Number\tEmail\tName\tDay\tType\tName\tDay\tType\tColumn 20\tColumn 21",
    "Example, Ada\t07/03 5:30 PM\tPrefers a text\tVisited\tElder\t40\t1 Jan 1986\t555-0100\tada@example.com\tJO\t06/02\tText\tDE\tMay 2026\t\t08/28\tText",
    "Sample, Bea\t\tNo number on file\tReach Out\tPriest\t22\t2 Feb 2004\tNo Phone\tNo Email\tJO\t09/29\tDriveby",
  ].join("\n");
  const state = brotherSheetToState(sheet, deps());
  assert.equal(state.people.length, 2);
  assert.equal(state.people[0].displayName, "Ada Example");
  assert.equal(state.people[0].phone, "555-0100");
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Phone Number"], undefined);
  assert.equal(state.outreachAttempts.filter((attempt) => attempt.personId === state.people[0].id).length, 3);
  assert.equal(state.outreachAttempts.some((attempt) => attempt.channel === "driveby"), true);
  assert.equal(state.people[1].phone, "");
  assert.equal(state.people[1].email, "");
  assert.match(state.people[1].notes, /No number on file/);

  const view = presentState(state, "2026-09");
  assert.equal(view.rosterMode, true);
  assert.equal(view.people[0].rosterStatusKey, "visited");
  assert.equal(view.people[0].priesthood, "Elder");
  assert.equal(view.people[0].age, undefined);
  assert.equal(view.people[0].birthday, undefined);
  assert.equal(view.people[0].sheetColumns.Age, undefined);
  assert.equal(view.people[0].sheetColumns.Birthday, undefined);
  assert.equal(state.people[0].sheetColumns.Age, undefined);
  assert.equal(state.people[0].sheetColumns.Birthday, undefined);
  assert.equal(JSON.stringify(view).includes("01/01/1986"), false);
  assert.equal(JSON.stringify(view).includes("1 Jan 1986"), false);
  assert.equal(view.people[0].appointment, "");
  assert.equal(view.people[0].appointmentPlace, "");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "07/03 5:30 PM");
  assert.equal(view.people[0].phone, "");
  assert.equal(view.people[0].email, "");
  assert.equal(view.people[1].rosterStatus, "Reach Out");
  assert.equal(rosterStatusKey("Re-Schedule, Visited"), "visited");
  assert.equal(canonicalRosterStatus("Re-Schedule, Visited"), "Visited");
  const revealed = presentState(state, "2026-09", { includePrivate: true });
  assert.equal(revealed.people[0].phone, "555-0100");
  assert.equal(JSON.stringify(view).includes("555-0100"), false);
  assert.equal(JSON.stringify(view).includes("ada@example.com"), false);
});

test("calendar marks scheduled days and reach-out days", () => {
  const marks = calendarMarks({
    people: [
      { id: "ada", rosterStatusKey: "scheduled", appointment: "10/21 7:00 PM" },
      { id: "bea", rosterStatusKey: "visited", appointment: "07/03 5:30 PM" },
      { id: "cy", rosterStatusKey: "reach_out" },
      { id: "dee", rosterStatusKey: "none" },
    ],
    outreachAttempts: [
      { personId: "cy", date: "2026-09-29" },
      { personId: "cy", date: "2026-09-29" },
      { personId: "dee", date: "2026-09-10" },
      { personId: "ada", date: "2026-10-21" },
    ],
    visits: [
      { personId: "eve", date: "2026-09-16", status: "scheduled" },
      { personId: "finn", date: "2026-09-02", status: "completed" },
    ],
  });
  assert.deepEqual(marks["2026-10-21"], { kinds: ["scheduled"], people: ["ada"] });
  assert.equal(marks["2026-07-03"], undefined);
  assert.deepEqual(marks["2026-09-29"], { kinds: ["reach_out"], people: ["cy"] });
  assert.equal(marks["2026-09-10"], undefined);
  assert.deepEqual(marks["2026-09-16"], { kinds: ["scheduled"], people: ["eve"] });
  assert.equal(marks["2026-09-02"], undefined);

  const sheet = [
    "Brother\tApt Date\tNOTES\tStatus\tPriesthood\tAge\tBirthday\tPhone Number\tEmail\tName\tDay\tType",
    "Example, Ada\t10/21 7:00 PM\t\tScheduled\tElder\t40\t1 Jan 1986\t\t\tJO\t09/29\tText",
    "Sample, Bea\t\t\tReach Out\tPriest\t22\t2 Feb 2004\t\t\tJO\t09/10\tText",
  ].join("\n");
  const view = presentState(brotherSheetToState(sheet, deps()), "2026-09");
  assert.deepEqual(view.calendarMarks["2026-10-21"], { kinds: ["scheduled"], people: [view.people[0].id] });
  assert.equal(view.calendarMarks["2026-09-29"], undefined);
  assert.deepEqual(view.calendarMarks["2026-09-10"], { kinds: ["reach_out"], people: [view.people[1].id] });
});

test("an outreach row records a presidency member, how they reached out, and the date", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
  };
  const clock = deps();
  state = logOutreach(state, {
    personId: "per_1",
    channel: "in_person",
    date: "2026-09-29",
    status: "contacted",
    by: "Josh Owens",
  }, clock);
  assert.equal(state.outreachAttempts[0].channel, "in_person");
  assert.equal(state.outreachAttempts[0].date, "2026-09-29");
  assert.equal(state.outreachAttempts[0].sheetColumns.By, "Josh Owens");
  state = logOutreach(state, {
    personId: "per_1",
    channel: "text",
    date: "2026-08-28",
    status: "contacted",
  }, clock);
  assert.equal(state.outreachAttempts[1].channel, "text");
  assert.equal(state.outreachAttempts[1].date, "2026-08-28");
  assert.equal(state.outreachAttempts[1].sheetColumns.By, undefined);
  const edited = updateOutreach(state, state.outreachAttempts[0].id, { by: "Tyler Sanders", channel: "phone", date: "2026-09-30" });
  assert.equal(edited.outreachAttempts[0].sheetColumns.By, "Tyler Sanders");
  assert.equal(edited.outreachAttempts[0].channel, "phone");
  assert.equal(edited.outreachAttempts[0].date, "2026-09-30");
  const cleared = updateOutreach(edited, edited.outreachAttempts[0].id, { by: "", channel: "text", date: "9/1/2026" });
  assert.equal(cleared.outreachAttempts[0].sheetColumns.By, undefined);
  const kept = cleared.outreachAttempts[1];
  const removed = removeOutreach(cleared, cleared.outreachAttempts[0].id);
  assert.equal(removed.outreachAttempts.length, 1);
  assert.equal(removed.outreachAttempts[0].id, kept.id);
  assert.equal(removed.people[0].displayName, "Ada Example");
  assert.throws(() => removeOutreach(removed, "missing"), /Outreach row not found/);
  assert.equal(cleared.outreachAttempts[0].date, "2026-09-01");
  assert.throws(() => logOutreach(state, {
    personId: "per_1",
    channel: "phone",
    date: "0002-08-10",
    status: "contacted",
  }, clock), /Outreach date/);

  state = setPresidency(state, [
    { name: "Mark Lillenberg", role: "changed" },
    { name: "Tyler Sanders" },
    { name: "Brad Conger" },
    { name: "Ada Example" },
    { name: "Harrison Bardo" },
  ]);
  const view = presentState(state, "2026-09");
  assert.deepEqual(view.presidency.map((member) => member.role), [
    "President",
    "1st Counselor",
    "2nd Counselor",
    "Secretary",
    "Asst. Secretary",
  ]);
  assert.equal(view.presidency[3].name, "Ada Example");
  assert.equal(view.presidency[0].phone, "");
  assert.equal(view.presidency[0].email, "");
  assert.equal(view.presidency.length, 5);
  state = setPresidency(state, view.presidency.map((member, index) => (
    index === 0 ? { ...member, phone: "555-0101", email: "ada@example.com" } : member
  )));
  assert.equal(presentState(state, "2026-09").presidency[0].phone, "555-0101");
  assert.equal(presentState(state, "2026-09").presidency[0].email, "ada@example.com");
  const withPhone = presentState(state, "2026-09");
  state = setPresidency(state, withPhone.presidency.map((member, index) => (
    index === 4 ? { ...member, phone: "5550101999" } : member
  )));
  assert.equal(presentState(state, "2026-09").presidency[4].phone, "(555) 010-1999");
  assert.equal(presentState(state, "2026-09").presidency[0].email, "ada@example.com");
  state = setPersonContact(state, "per_1", { phone: "1 (555) 010-2000" });
  assert.equal(state.people[0].phone, "(555) 010-2000");
  assert.equal(presentState(state, "2026-09").presidency[1].phone, "");

  const migrated = activePresidency({
    presidency: [
      { name: "Mark Lillenberg", role: "EQ President" },
      { name: "Tyler Sanders", role: "EQ Counselor" },
      { name: "Brad Conger", role: "EQ Counselor" },
      { name: "Josh Owens", role: "EQ Assistant Secretary" },
      { name: "Harrison Bardo", role: "EQ Secretary" },
    ],
  });
  assert.deepEqual(migrated.map((member) => `${member.role}: ${member.name}`), [
    "President: Mark Lillenberg",
    "1st Counselor: Tyler Sanders",
    "2nd Counselor: Brad Conger",
    "Secretary: Harrison Bardo",
    "Asst. Secretary: Josh Owens",
  ]);
});

test("an assignment card keeps the household and address", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Guest, Cam", list: "youth", sheetColumns: { Brother: "Guest, Cam" } }, ids);
  state = setPersonContact(state, "per_1", {
    phone: "555-0100",
    email: "cam@example.com",
    household: "Cam\nAda",
    address: "1 Main St\nTown WA 98607",
  });
  const person = state.people[0];
  assert.equal(person.phone, "555-0100");
  assert.equal(person.email, "cam@example.com");
  assert.equal(person.household, "Cam\nAda");
  assert.equal(person.sheetColumns["Household Members"], "Cam\nAda");
  assert.equal(person.sheetColumns.Address, "1 Main St\nTown WA 98607");
});

test("a youth ministry meeting and a family visit mark the calendar", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Example, Ada", group: "priests", sheetColumns: { Brother: "Example, Ada" } }, ids);
  state = addPerson(state, { displayName: "Guest, Cam", list: "youth", sheetColumns: { Brother: "Guest, Cam", Assigned: "Example, Ada" } }, ids);
  state = setPersonContact(state, "per_1", { meetingDate: { date: "2026-10-21", time: "19:00" }, companion: "Sample, Bea" });
  state = setPersonContact(state, "per_2", { response: "Responded", visitDate: { date: "2026-10-22", time: "18:30" } });
  assert.equal(state.people[0].sheetColumns["Meeting Date"], "10/21 7:00 PM");
  assert.equal(state.people[0].sheetColumns.Companion, "Sample, Bea");
  assert.equal(state.people[1].sheetColumns.Response, "Responded");
  assert.equal(state.people[1].sheetColumns["Visit Date"], "10/22 6:30 PM");
  assert.equal(state.people[1].sheetColumns["Visited On"], undefined);
  const marks = presentState(state, "2026-10").calendarMarks;
  assert.deepEqual(marks["2026-10-21"], { kinds: ["scheduled"], people: ["per_1"] });
  assert.deepEqual(marks["2026-10-22"], { kinds: ["scheduled"], people: ["per_2"] });
  state = setPersonContact(state, "per_2", { response: "" });
  assert.equal(state.people[1].sheetColumns.Response, undefined);
});

test("removing a youth assignment deletes that household", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Example, Ada", group: "priests", sheetColumns: { Brother: "Example, Ada" } }, ids);
  state = addPerson(state, { displayName: "Guest, Cam", list: "youth", sheetColumns: { Brother: "Guest, Cam", Assigned: "Example, Ada" } }, ids);
  const removed = removePerson(state, "per_2");
  assert.equal(removed.people.map((person) => person.id).join(","), "per_1");
  assert.throws(() => removePerson(removed, "per_1"), /youth assignment/);
});

test("a young man's priesthood is stored on his card and chooses his quorum", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Example, Ada", group: "priests", sheetColumns: { Brother: "Example, Ada" } }, ids);
  assert.equal(state.people[0].sheetColumns.Priesthood, "Priest");
  assert.equal(state.people[0].group, "priests");
  state = addPerson(state, { displayName: "Sample, Bea", group: "teachers", sheetColumns: { Brother: "Sample, Bea", Priesthood: "Deacon" } }, ids);
  assert.equal(state.people[1].sheetColumns.Priesthood, "Deacon");
  state = setPersonContact(state, "per_1", { priesthood: "Teacher" });
  assert.equal(state.people[0].group, "teachers");
  assert.equal(state.people[0].sheetColumns.Priesthood, "Teacher");
  state = addPerson(state, { displayName: "Keeper, Ed", sheetColumns: { Brother: "Keeper, Ed", Priesthood: "Elder" } }, ids);
  state = setPersonContact(state, "per_3", { priesthood: "Priest" });
  assert.equal(state.people[2].group, undefined);
  assert.equal(state.people[2].sheetColumns.Priesthood, "Priest");
});

test("a youth member keeps a quorum and a blank leadership name", async () => {
  let state = emptyState();
  state = addPerson(state, {
    displayName: "Example, Ada",
    phone: "555-0101",
    email: "ada@example.com",
    group: "priests",
    sheetColumns: { Brother: "Example, Ada", Priesthood: "Priest" },
  }, deps());
  state = addPerson(state, {
    displayName: "Sample, Bea",
    group: "teachers",
    sheetColumns: { Brother: "Sample, Bea", Priesthood: "Teacher" },
  }, deps());
  state = setYouthLeadership(state, {
    priests: [
      { name: "Sample, Bea", phone: "555-0102", email: "bea@example.com" },
      { name: "Example, Ada" },
    ],
    teachers: [{ name: "Sample, Bea" }],
  });
  assert.equal(state.people[0].group, "priests");
  state = addPerson(state, { displayName: "Guest, Cam", list: "youth", sheetColumns: { Brother: "Guest, Cam" } }, deps());
  assert.equal(state.people[1].group, "teachers");
  assert.equal(state.people.find((person) => person.displayName === "Guest, Cam").list, "youth");
  assert.equal(state.people.find((person) => person.displayName === "Guest, Cam").group, undefined);
  assert.equal(state.youthLeadership.priests.length, 7);
  assert.equal(state.youthLeadership.teachers.length, 6);
  assert.equal(state.youthLeadership.priests[4].name, "");
  assert.equal(state.youthLeadership.teachers[5].name, "");
  const view = presentState(state, "2026-10", { includePrivate: true });
  const priests = view.people.filter((person) => person.group === "priests");
  assert.equal(priests.length, 1);
  assert.equal(priests[0].sheetName, "Example, Ada");
  assert.equal(priests[0].birthday, undefined);
  assert.equal(priests[0].age, undefined);
  assert.equal(priests[0].rosterStatus, "");
  assert.equal(priests[0].phone, "555-0101");
  assert.equal(view.youthLeadership.priests[0].name, "Sample, Bea");
  assert.equal(view.youthLeadership.priests[4].role, "Adviser");
  assert.equal(view.youthLeadership.teachers[5].role, "Specialist");
  const directory = await mkdtemp(path.join(tmpdir(), "portal-youth-"));
  const store = createStore(path.join(directory, "portal.json"));
  await store.update(() => state);
  const saved = await store.read();
  assert.equal(saved.youthLeadership.priests[4].name, "");
  assert.equal(saved.people.filter((person) => person.group === "teachers").length, 1);
  assert.equal(JSON.stringify(saved).includes("555-0101"), true);
});

test("the fresh portal and the csv template contain no member rows", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "portal-"));
  const store = createStore(path.join(directory, "portal.json"));
  assert.equal((await store.read()).people.length, 0);
  const template = await readFile(new URL("../templates/outreach-import-template.csv", import.meta.url), "utf8");
  assert.deepEqual(template.trim().split(/\r?\n/), ["Name,Phone,Email,Household,Notes"]);
  const ignore = await readFile(new URL("../.gitignore", import.meta.url), "utf8");
  assert.match(ignore, /data\/\*\.json/);
});

test("http api schedules a visit and hides contact details by default", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "portal-"));
  const server = createPortalServer(createStore(path.join(directory, "portal.json")));
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const health = await fetch(`${base}/api/health`);
    assert.equal((await health.json()).ok, true);

    const created = await fetch(`${base}/api/people`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Ada Example", phone: "CONTACT-TOKEN-PHONE", email: "ada@example.com", month: "2026-09" }),
    });
    assert.equal(created.status, 201);
    const hidden = await created.json();
    assert.equal(JSON.stringify(hidden).includes("CONTACT-TOKEN-PHONE"), false);
    const personId = hidden.people[0].id;

    const scheduled = await fetch(`${base}/api/schedule`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        personId,
        replyChannel: "phone",
        replyDate: "2026-09-29",
        date: "2026-09-30",
        slotKey: "wed-1900",
        month: "2026-09",
      }),
    });
    const body = await scheduled.json();
    assert.equal(scheduled.status, 201);
    assert.equal(body.visits[0].calendar.name, "Elders Quorum Calendar");
    assert.equal(body.visits[0].calendar.intendedFor.length, 5);
    assert.equal(body.slots.find((slot) => slot.slotKey === "wed-1900" && slot.date === "2026-09-30").status, "scheduled");

    const comment = await fetch(`${base}/api/comments`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ targetType: "visit", targetId: body.visits[0].id, authorName: "Harrison Bardo", body: "On my calendar too.", month: "2026-09" }),
    });
    assert.equal(comment.status, 201);

    const page = await fetch(`${base}/`);
    assert.match(await page.text(), /Ministering visits/);
    const favicon = await fetch(`${base}/favicon.ico`);
    assert.equal(favicon.status, 204);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("a member directory list fills an assignment card and keeps a brother phone", async () => {
  const text = `Name
Household Members\tAddress\tPhone Number\tE-mail

Example, Ana & Ben\t
Ana
Ben
10 Example St
Town WA 98607
(360) 555-0100\tana@example.com

Sample, Cam\t
Cam
Out-of-Unit
20 Other Ave
Apt 2
Town WA 98607
555-0199\t

Child, Dee\t
Dee
10 Example St
Town WA 98607
`;
  const records = parseDirectory(text);
  assert.equal(records.length, 3);
  assert.deepEqual(records[0].members, ["Ana", "Ben"]);
  assert.equal(records[0].address, "10 Example St\nTown WA 98607");
  assert.equal(records[0].phone, "(360) 555-0100");
  assert.equal(records[0].email, "ana@example.com");
  assert.deepEqual(records[1].members, ["Cam (Out-of-Unit)"]);
  assert.equal(records[1].phone, "555-0199");
  assert.equal(records[1].address.includes("Apt 2"), true);
  assert.equal(findDirectoryRecord("Example, Ana", records).name, "Example, Ana & Ben");
  assert.equal(findDirectoryRecord("Dee", records), null);

  const state = applyDirectory({
    people: [
      {
        id: "per_assignment",
        list: "youth",
        displayName: "Ana Example",
        phone: "",
        email: "",
        household: "",
        sheetColumns: { Brother: "Example, Ana & Ben" },
      },
      {
        id: "per_brother",
        displayName: "Ana Example",
        phone: "(360) 555-2222",
        email: "kept@example.com",
        household: "",
        sheetColumns: { Brother: "Example, Ana", Address: "Sheet address" },
      },
    ],
  }, records);
  const assignment = state.people.find((person) => person.id === "per_assignment");
  const brother = state.people.find((person) => person.id === "per_brother");
  assert.equal(assignment.household, "Ana\nBen");
  assert.equal(assignment.sheetColumns.Address, "10 Example St\nTown WA 98607");
  assert.equal(assignment.phone, "(360) 555-0100");
  assert.equal(assignment.email, "ana@example.com");
  assert.equal(brother.household, "Ana\nBen");
  assert.equal(brother.phone, "(360) 555-2222");
  assert.equal(brother.email, "kept@example.com");
  assert.equal(brother.sheetColumns.Address, "Sheet address");
  assert.equal(state.directory.length, 3);

  const hidden = presentState({ ...emptyState(), directory: state.directory, people: [] }, "2026-10", { includePrivate: false });
  assert.equal(hidden.directory[0].phone, "");
  assert.equal(hidden.directory[0].email, "");
  assert.equal(hidden.directory[0].address, "");
  assert.deepEqual(hidden.directory[0].members, ["Ana", "Ben"]);
  const shown = presentState({ ...emptyState(), directory: state.directory, people: [] }, "2026-10", { includePrivate: true });
  assert.equal(shown.directory[0].phone, "(360) 555-0100");

  const linked = {
    ...emptyState(),
    directory: [{
      id: "dir_1",
      name: "Example, Ana & Ben",
      members: ["Ana", "Ben"],
      address: "10 Example St",
      phone: "(360) 555-0100",
      email: "ana@example.com",
    }],
    people: [{
      id: "per_youth",
      group: "priests",
      displayName: "Ana Example",
      phone: "",
      email: "",
      household: "",
      sheetColumns: { Brother: "Example, Ana" },
    }],
  };
  const withCompanion = setDirectoryCompanion(linked, { directoryId: "dir_1", member: "Ana", companion: "Example, Ben" });
  assert.equal(withCompanion.directory[0].memberCompanions.ana, "Example, Ben");
  assert.equal(withCompanion.people[0].sheetColumns.Companion, "Example, Ben");
  const assigned = assignDirectoryHousehold(withCompanion, { directoryId: "dir_1", youth: "Example, Ana", companion: "Example, Ben" }, deps());
  const visits = assigned.people.filter((person) => person.list === "youth");
  assert.equal(visits.length, 1);
  assert.equal(visits[0].sheetColumns.Brother, "Example, Ana & Ben");
  assert.equal(visits[0].sheetColumns.Assigned, "Example, Ana | Example, Ben");
  assert.equal(visits[0].phone, "(360) 555-0100");
  assert.equal(visits[0].sheetColumns.Address, "10 Example St");
  const again = assignDirectoryHousehold(assigned, { directoryId: "dir_1", youth: "Example, Ana", companion: "Example, Cam" }, deps());
  const still = again.people.filter((person) => person.list === "youth");
  assert.equal(still.length, 1);
  assert.equal(still[0].sheetColumns.Assigned, "Example, Ana | Example, Cam");
  assert.equal(still[0].phone, "(360) 555-0100");
  const kept = applyDirectory(withCompanion, [{ name: "Example, Ana & Ben", members: ["Ana"], address: "10 Example St", phone: "(360) 555-0100", email: "ana@example.com" }]);
  assert.equal(kept.directory[0].memberCompanions.ana, "Example, Ben");
  const edited = updateDirectoryHousehold(withCompanion, {
    directoryId: "dir_1",
    name: "Example, Ana & Ben",
    members: "Example, Ana\nExample, Ben",
    address: "11 Example St",
    phone: "(360) 555-0100",
    email: "ana@example.com",
  });
  assert.equal(edited.directory[0].members.join("|"), "Ana|Ben");
  assert.equal(edited.directory[0].memberCompanions.ana, "Example, Ben");
  assert.equal(edited.directory[0].address, "11 Example St");
  assert.equal(edited.people.length, withCompanion.people.length);

  const folder = await mkdtemp(path.join(tmpdir(), "portal-directory-"));
  const store = createStore(path.join(folder, "portal.json"));
  await store.update(() => ({ ...emptyState(), ...state }));
  const saved = await store.read();
  assert.equal(saved.directory.length, 3);
  assert.equal(saved.people.find((person) => person.id === "per_brother").phone, "(360) 555-2222");

  const server = createPortalServer(store);
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const { port } = server.address();
    const response = await fetch(`http://127.0.0.1:${port}/api/directory`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text, includePrivate: true, month: "2026-10" }),
    });
    assert.equal(response.status, 200);
    const body = await response.json();
    assert.equal(body.directory.length, 3);
    assert.equal(body.directory[0].phone, "(360) 555-0100");
    const brother = body.people.find((person) => person.id === "per_brother");
    assert.equal(brother.phone, "(360) 555-2222");
    assert.equal(brother.household, "Ana\nBen");
    assert.equal(brother.sheetColumns.Address, "Sheet address");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

test("moving a directory person keeps both households and their companions", () => {
  const state = {
    ...emptyState(),
    directory: [
      {
        id: "dir_1",
        name: "Example, Ana & Ben",
        members: ["Ana", "Ben"],
        address: "10 Example St",
        phone: "(360) 555-0100",
        email: "ana@example.com",
        memberCompanions: { ana: "Example, Cam", ben: "Example, Dee" },
      },
      {
        id: "dir_2",
        name: "Sample, Cam",
        members: ["Cam"],
        address: "20 Other Ave",
        phone: "",
        email: "",
        memberCompanions: {},
      },
    ],
    people: [{ id: "per_1", displayName: "Keep" }],
  };
  const moved = moveDirectoryPerson(state, { directoryId: "dir_1", member: "Ben", householdId: "dir_2" });
  assert.deepEqual(moved.directory[0].members, ["Ana"]);
  assert.equal(moved.directory[0].address, "10 Example St");
  assert.equal(moved.directory[0].phone, "(360) 555-0100");
  assert.equal(moved.directory[0].memberCompanions.ana, "Example, Cam");
  assert.equal(moved.directory[0].memberCompanions.ben, undefined);
  assert.deepEqual(moved.directory[1].members, ["Cam", "Ben"]);
  assert.equal(moved.directory[1].address, "20 Other Ave");
  assert.equal(moved.directory[1].memberCompanions.ben, "Example, Dee");
  assert.equal(moved.people.length, 1);
  assert.equal(moved.people[0].displayName, "Keep");
  const joined = moveDirectoryPerson(moved, { directoryId: "dir_1", member: "Ana", householdId: "dir_2" });
  assert.equal(joined.directory.length, 1);
  assert.deepEqual(joined.directory[0].members, ["Cam", "Ben", "Ana"]);
  assert.equal(joined.directory[0].address, "20 Other Ave");
  assert.equal(joined.people[0].displayName, "Keep");
});

test("a directory member can be added or removed without touching the roster", () => {
  const state = {
    ...emptyState(),
    directory: [{
      id: "dir_1",
      name: "Example, Ana & Ben",
      members: ["Ana", "Ben"],
      address: "10 Example St",
      phone: "(360) 555-0100",
      email: "ana@example.com",
      memberCompanions: { ana: "Example, Cam" },
    }],
    people: [{ id: "per_1", displayName: "Keep" }],
  };
  const added = addDirectoryMember(state, { name: "Example, Dee", householdId: "dir_1" }, { id: () => "dir_new" });
  assert.deepEqual(added.directory[0].members, ["Ana", "Ben", "Dee"]);
  assert.equal(added.directory[0].address, "10 Example St");
  assert.equal(added.directory[0].memberCompanions.ana, "Example, Cam");
  assert.equal(added.people.length, 1);
  const created = addDirectoryMember(state, { name: "Sample, Cam", householdName: "Sample, Cam" }, { id: () => "dir_new" });
  assert.equal(created.directory.length, 2);
  assert.equal(created.directory[1].id, "dir_new");
  assert.deepEqual(created.directory[1].members, ["Cam"]);
  assert.equal(created.directory[0].members.join("|"), "Ana|Ben");
  const filled = addDirectoryMember(state, {
    name: "Sample, Cam",
    householdName: "Sample, Cam",
    address: "9 New St",
    phone: "3605550199",
    email: "cam@example.com",
    companion: "Example, Ana",
    visitHouseholdId: "dir_1",
  }, { id: () => "dir_new" });
  assert.equal(filled.directory[1].address, "9 New St");
  assert.equal(filled.directory[1].phone, "(360) 555-0199");
  assert.equal(filled.directory[1].email, "cam@example.com");
  assert.equal(filled.directory[1].memberCompanions.cam, "Example, Ana");
  assert.deepEqual(filled.directory[1].memberVisits.cam, [{ directoryId: "dir_1", label: "Example, Ana & Ben" }]);
  assert.equal(filled.directory[0].address, "10 Example St");
  assert.equal(filled.directory[0].phone, "(360) 555-0100");
  assert.equal(filled.people[0].displayName, "Keep");
  const removed = removeDirectoryMember(added, { directoryId: "dir_1", member: "Ben" });
  assert.deepEqual(removed.directory[0].members, ["Ana", "Dee"]);
  assert.equal(removed.directory[0].phone, "(360) 555-0100");
  assert.equal(removed.directory[0].memberCompanions.ana, "Example, Cam");
  assert.equal(removed.people[0].displayName, "Keep");
  const gone = removeDirectoryMember(state, { directoryId: "dir_1", member: "Ana" });
  const last = removeDirectoryMember(gone, { directoryId: "dir_1", member: "Ben" });
  assert.equal(last.directory.length, 0);
  assert.equal(last.people.length, 1);
});

test("a man added in the directory also lands on ministering visits", () => {
  const state = {
    ...emptyState(),
    directory: [{
      id: "dir_wang",
      name: "Wang",
      members: ["Henry"],
      phone: "(360) 555-0101",
      email: "hidden@example.com",
      address: "1 Hidden St",
    }, {
      id: "dir_ada",
      name: "Example, Ada",
      members: ["Ada"],
      phone: "(360) 555-0102",
    }],
    people: [
      { id: "per_priest", group: "priests", displayName: "Youth, Pat", phone: "", email: "", household: "", notes: "", sheetColumns: { Brother: "Youth, Pat", Priesthood: "Priest" }, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" },
      { id: "per_brother", displayName: "Keeper, Ed", phone: "555-0103", email: "ed@example.com", household: "", notes: "", sheetColumns: { Brother: "Keeper, Ed", Priesthood: "Unordained" }, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" },
      { id: "per_woman", displayName: "Guest, Bea", phone: "", email: "", household: "", notes: "", sheetColumns: { Brother: "Guest, Bea" }, createdAt: "2026-10-01T00:00:00.000Z", updatedAt: "2026-10-01T00:00:00.000Z" },
    ],
  };
  state.directory.push({ id: "dir_ed", name: "Keeper, Ed", members: ["Ed"], phone: "(360) 555-0103" });
  state.directory.push({ id: "dir_pat", name: "Youth, Pat", members: ["Pat"] });
  const synced = syncDirectoryMen(state, { id: () => "per_henry" });
  const henry = synced.people.find((person) => person.id === "per_henry");
  assert.equal(henry.displayName, "Wang, Henry");
  assert.equal(henry.sheetColumns.Brother, "Wang, Henry");
  assert.equal(henry.sheetColumns.Priesthood, "Unordained");
  assert.equal(henry.phone, "");
  assert.equal(henry.email, "");
  assert.equal(henry.list, undefined);
  assert.equal(henry.group, undefined);
  assert.equal(synced.people.filter((person) => person.group === "priests").length, 1);
  assert.equal(synced.people.find((person) => person.id === "per_woman").displayName, "Guest, Bea");
  assert.equal(synced.people.filter((person) => person.sheetColumns.Brother === "Keeper, Ed").length, 1);
  assert.equal(syncDirectoryMen(synced).people.length, synced.people.length);
  assert.equal(synced.directory.find((row) => row.id === "dir_wang").phone, "(360) 555-0101");
  const added = addDirectoryMember(emptyState(), {
    name: "Sample, Cam",
    householdName: "Sample, Cam",
    phone: "3605550199",
    email: "cam@example.com",
    man: true,
  }, { id: (prefix) => (prefix === "per" ? "per_cam" : "dir_cam") });
  const brother = added.people.find((person) => person.id === "per_cam");
  assert.equal(brother.sheetColumns.Brother, "Sample, Cam");
  assert.equal(brother.sheetColumns.Priesthood, "Unordained");
  assert.equal(brother.phone, "");
  assert.equal(added.directory[0].phone, "(360) 555-0199");
  const marked = setDirectoryMan(state, { directoryId: "dir_ada", member: "Ada", man: true }, { id: () => "per_ada_brother" });
  assert.equal(marked.people.find((person) => person.id === "per_woman").displayName, "Guest, Bea");
  assert.equal(marked.people.find((person) => person.id === "per_ada_brother").sheetColumns.Brother, "Example, Ada");
  assert.equal(marked.people.find((person) => person.id === "per_ada_brother").sheetColumns.Priesthood, "Unordained");
  assert.equal(marked.people.find((person) => person.id === "per_ada_brother").phone, "");
  const kept = setDirectoryMan(synced, { directoryId: "dir_ed", member: "Ed", man: true }, { id: () => "per_dup" });
  assert.equal(kept.people.some((person) => person.id === "per_dup"), false);
});

test("people at the same address join that household", () => {
  assert.equal(
    directoryAddressKey("10 Example St\nSample WA 98607"),
    directoryAddressKey("10 Example St\nSample WA 98607-2618"),
  );
  assert.notEqual(
    directoryAddressKey("10 Example St\nApt A107\nSample WA 98607"),
    directoryAddressKey("10 Example St\nApt B-113\nSample WA 98607"),
  );
  const people = [{ id: "per_1", displayName: "Keep" }];
  const state = {
    ...emptyState(),
    people,
    directory: [
      {
        id: "dir_home",
        name: "Sample, Mike & Melinda",
        members: ["Mike", "Melinda"],
        address: "10 Example St\nSample WA 98607",
        phone: "(360) 555-0100",
        email: "home@example.com",
        memberCompanions: { mike: "Example, Ana" },
      },
      {
        id: "dir_jacob",
        name: "Sample, Jacob",
        members: ["Jacob"],
        address: "10 Example St\nSample WA 98607-2618",
        phone: "(360) 555-0199",
        email: "jacob@example.com",
        memberCompanions: { jacob: "Example, Ben" },
      },
      {
        id: "dir_other",
        name: "Other, Cam",
        members: ["Cam"],
        address: "10 Example St\nSample WA 98607",
        phone: "",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_a",
        name: "Alone, Ann",
        members: ["Ann"],
        address: "20 Other Ave\nSample WA 98607",
        phone: "(360) 555-0111",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_b",
        name: "Alone, Bob",
        members: ["Bob"],
        address: "20 Other Ave\nSample WA 98607",
        phone: "",
        email: "bob@example.com",
        memberCompanions: { bob: "Example, Dee" },
      },
      {
        id: "dir_c",
        name: "Separate, Carl",
        members: ["Carl"],
        address: "20 Other Ave\nSample WA 98607",
        phone: "(360) 555-0122",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_left",
        name: "Left, Ada & Ben",
        members: ["Ada", "Ben"],
        address: "30 Shared Ct\nSample WA 98607",
        phone: "(360) 555-0133",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_right",
        name: "Right, Cam & Dee",
        members: ["Cam", "Dee"],
        address: "30 Shared Ct\nSample WA 98607",
        phone: "(360) 555-0144",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_apt",
        name: "Unit, Amy",
        members: ["Amy"],
        address: "40 Unit Rd\nApt A107\nSample WA 98607",
        phone: "",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_apt2",
        name: "Unit, Bea",
        members: ["Bea"],
        address: "40 Unit Rd\nApt B-113\nSample WA 98607",
        phone: "",
        email: "",
        memberCompanions: {},
      },
    ],
  };
  const merged = mergeDirectoryByAddress(state);
  assert.equal(merged.people, people);
  const home = merged.directory.find((row) => row.id === "dir_home");
  assert.deepEqual(home.members, ["Mike", "Melinda", "Jacob", "Other, Cam"]);
  assert.equal(home.phone, "(360) 555-0100");
  assert.equal(home.email, "home@example.com");
  assert.equal(home.address, "10 Example St\nSample WA 98607");
  assert.equal(home.memberCompanions.mike, "Example, Ana");
  assert.equal(home.memberCompanions.jacob, "Example, Ben");
  assert.equal(merged.directory.find((row) => row.id === "dir_jacob"), undefined);
  assert.equal(merged.directory.find((row) => row.id === "dir_other"), undefined);
  const alone = merged.directory.find((row) => row.id === "dir_a");
  assert.equal(alone.name, "Alone, Ann & Bob");
  assert.deepEqual(alone.members, ["Ann", "Bob"]);
  assert.equal(alone.phone, "(360) 555-0111");
  assert.equal(alone.email, "bob@example.com");
  assert.equal(alone.memberCompanions.bob, "Example, Dee");
  assert.equal(merged.directory.find((row) => row.id === "dir_b"), undefined);
  const separate = merged.directory.find((row) => row.id === "dir_c");
  assert.equal(separate.name, "Separate, Carl");
  assert.deepEqual(separate.members, ["Carl"]);
  assert.deepEqual(merged.directory.find((row) => row.id === "dir_left").members, ["Ada", "Ben"]);
  assert.deepEqual(merged.directory.find((row) => row.id === "dir_right").members, ["Cam", "Dee"]);
  assert.equal(merged.directory.find((row) => row.id === "dir_apt").members[0], "Amy");
  assert.equal(merged.directory.find((row) => row.id === "dir_apt2").members[0], "Bea");
});

test("a ministering companionship keeps its companions and assigned households", () => {
  const people = [{ id: "per_1", displayName: "Keep" }];
  const state = {
    ...emptyState(),
    people,
    directory: [
      {
        id: "dir_home",
        name: "Sample, Mike & Melinda",
        members: ["Mike", "Melinda", "Jacob"],
        address: "10 Example St",
        phone: "",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_ada",
        name: "Keeper, Ada & Bob",
        members: ["Ada", "Bob", "Cam"],
        address: "20 Other Ave",
        phone: "",
        email: "",
        memberCompanions: {},
      },
      {
        id: "dir_bea",
        name: "Alone, Bea",
        members: ["Bea"],
        address: "30 Side Ln",
        phone: "",
        email: "",
        memberCompanions: {},
      },
    ],
  };
  const trio = applyMinisteringGroups(state, [{
    members: ["Keeper, Ada", "Keeper, Bob", "Keeper, Cam"],
    households: ["Sample, Jacob", "Alone, Bea"],
  }]);
  assert.equal(trio.people, people);
  const keepers = trio.directory.find((row) => row.id === "dir_ada");
  assert.deepEqual(keepers.memberCompanions.ada, ["Keeper, Bob", "Keeper, Cam"]);
  assert.deepEqual(keepers.memberCompanions.bob, ["Keeper, Ada", "Keeper, Cam"]);
  assert.deepEqual(keepers.memberVisits.ada.map((item) => item.label), ["Sample, Jacob", "Alone, Bea"]);
  assert.equal(keepers.memberVisits.ada[0].directoryId, "dir_home");
  assert.equal(keepers.memberVisits.cam[1].directoryId, "dir_bea");
  const pair = applyMinisteringGroups(state, [{
    members: ["Sample, Mike", "Alone, Bea"],
    households: ["Keeper, Ada & Bob"],
  }]);
  const sample = pair.directory.find((row) => row.id === "dir_home");
  assert.equal(sample.memberCompanions.mike, "Alone, Bea");
  assert.equal(sample.memberVisits.mike[0].label, "Keeper, Ada & Bob");
  assert.equal(sample.memberVisits.mike[0].directoryId, "dir_ada");
  const bea = pair.directory.find((row) => row.id === "dir_bea");
  assert.equal(bea.memberCompanions.bea, "Sample, Mike");
  const added = addDirectoryVisit(pair, { directoryId: "dir_bea", member: "Bea", householdId: "dir_home" });
  assert.deepEqual(added.directory.find((row) => row.id === "dir_bea").memberVisits.bea.map((item) => item.label), ["Keeper, Ada & Bob", "Sample, Mike & Melinda"]);
  assert.equal(added.people[0].displayName, "Keep");
});

test("the shared portal requires an invited Google account", async () => {
  const allow = parseAllowlist("Leader@Example.com, second@example.com");
  assert.equal(emailAllowed("leader@example.com", allow), true);
  assert.equal(emailAllowed("other@example.com", allow), false);
  const directory = await mkdtemp(path.join(tmpdir(), "portal-auth-"));
  const server = createPortalServer(createStore(path.join(directory, "portal.json")), {
    requireAuth: true,
    allow,
    authenticate(request) {
      const header = String(request.headers.authorization || "");
      if (header === "Bearer allowed") return "leader@example.com";
      if (header === "Bearer other") return "other@example.com";
      throw new PortalError("Sign in required", 401);
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  try {
    const config = await fetch(`${base}/api/config`);
    assert.equal((await config.json()).auth, true);
    const anonymous = await fetch(`${base}/api/state`);
    assert.equal(anonymous.status, 401);
    const stranger = await fetch(`${base}/api/state`, { headers: { authorization: "Bearer other" } });
    assert.equal(stranger.status, 403);
    const invited = await fetch(`${base}/api/people`, {
      method: "POST",
      headers: { authorization: "Bearer allowed", "content-type": "application/json" },
      body: JSON.stringify({ displayName: "Ada Example" }),
    });
    assert.equal(invited.status, 201);
    const reset = await fetch(`${base}/api/reset`, {
      method: "POST",
      headers: { authorization: "Bearer allowed" },
    });
    assert.equal(reset.status, 403);
    const saved = await createStore(path.join(directory, "portal.json")).read();
    assert.equal(saved.people.length, 1);
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});

function scheduledPerson() {
  return {
    id: "per_1",
    displayName: "Ada Example",
    phone: "",
    email: "",
    household: "",
    notes: "",
    sheetColumns: { Status: "Scheduled" },
    createdAt: "2026-09-29T12:00:00.000Z",
    updatedAt: "2026-09-29T12:00:00.000Z",
  };
}

function mockResponse() {
  return {
    headersSent: false,
    statusCode: 0,
    body: "",
    writeHead(status) {
      this.statusCode = status;
      this.headersSent = true;
    },
    end(payload = "") {
      this.body = payload;
      this.headersSent = true;
    },
  };
}

test("a scheduled check marks visited when the body arrives during sign-in", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "portal-check-"));
  const store = createStore(path.join(directory, "portal.json"));
  await store.write({ ...emptyState(), people: [scheduledPerson()] });
  const request = new EventEmitter();
  request.method = "POST";
  request.url = "/api/people/per_1/status";
  request.headers = { authorization: "Bearer allowed" };
  request.destroy = () => {};
  const handler = createPortalHandler(store, {
    requireAuth: true,
    allow: parseAllowlist("leader@example.com"),
    authenticate() {
      request.emit("data", Buffer.from(JSON.stringify({ status: "Visited" })));
      request.emit("end");
      return "leader@example.com";
    },
  });
  const response = mockResponse();
  await Promise.race([
    handler(request, response),
    new Promise((_, reject) => setTimeout(() => reject(new Error("status update hung")), 1000)),
  ]);
  assert.equal(response.statusCode, 200);
  const payload = JSON.parse(response.body);
  assert.equal(payload.people[0].rosterStatusKey, "visited");
  assert.equal(payload.people[0].rosterStatus, "Visited");
  const saved = await store.read();
  assert.equal(saved.people[0].sheetColumns.Status, "Visited");
});

test("a scheduled check still marks visited when the platform already read the body", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "portal-check-raw-"));
  const store = createStore(path.join(directory, "portal.json"));
  await store.write({ ...emptyState(), people: [scheduledPerson()] });
  const request = new EventEmitter();
  request.method = "POST";
  request.url = "/api/people/per_1/status";
  request.headers = { authorization: "Bearer allowed", "content-length": "20" };
  request.readableEnded = true;
  request.rawBody = Buffer.from(JSON.stringify({ status: "Visited" }));
  request.destroy = () => {};
  const handler = createPortalHandler(store, {
    requireAuth: true,
    allow: parseAllowlist("leader@example.com"),
    authenticate() {
      return "leader@example.com";
    },
  });
  const response = mockResponse();
  await Promise.race([
    handler(request, response),
    new Promise((_, reject) => setTimeout(() => reject(new Error("status update hung")), 1000)),
  ]);
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).people[0].rosterStatusKey, "visited");
});

test("removing one saved companion leaves the other and ignores a youth assignment", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ada & Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: ["Keeper, Anthony", "Other, Cam"] },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }],
    people: [{
      id: "per_visit",
      list: "youth",
      displayName: "Sample, Ada & Ben",
      phone: "",
      email: "",
      household: "Ada\nBen",
      notes: "",
      sheetColumns: { Brother: "Sample, Ada & Ben", Assigned: "Youth, Pat | Sample, Ben" },
      createdAt: "2026-10-07T00:00:00.000Z",
      updatedAt: "2026-10-07T00:00:00.000Z",
    }],
  };
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Keeper, Anthony", remove: true });
  assert.equal(state.directory[0].memberCompanions.ben, "Other, Cam");
  assert.equal(state.people[0].sheetColumns.Assigned, "Youth, Pat | Sample, Ben");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Other, Cam", remove: true });
  assert.equal(state.directory[0].memberCompanions.ben, undefined);
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Keeper, Anthony" });
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "" });
  assert.equal(state.directory[0].memberCompanions.ben, undefined);
});

test("adding a second companion keeps the first", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }],
  };
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Keeper, Anthony" });
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Keeper, Sam" });
  assert.deepEqual(state.directory[0].memberCompanions.ben, ["Keeper, Anthony", "Keeper, Sam"]);
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "Anthony Keeper" });
  assert.deepEqual(state.directory[0].memberCompanions.ben, ["Keeper, Anthony", "Keeper, Sam"]);
  state = setDirectoryCompanion(state, { directoryId: "dir_home", member: "Ben", companion: "" });
  assert.equal(state.directory[0].memberCompanions.ben, undefined);
});

test("a directory person can ask for a youth visit and volunteer on a day", () => {
  const home = {
    id: "dir_home",
    name: "Sample, Ada & Ben",
    members: ["Ada", "Ben"],
    address: "1 Example St",
    phone: "",
    email: "",
    memberCompanions: {},
    memberVisits: {},
  };
  let state = {
    ...emptyState(),
    directory: [home, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }],
    people: [
      { id: "per_ada", group: "priests", displayName: "Ada Youth", phone: "", email: "", household: "", notes: "", sheetColumns: { Brother: "Youth, Ada" }, createdAt: "2026-10-07T00:00:00.000Z", updatedAt: "2026-10-07T00:00:00.000Z" },
      { id: "per_ben", group: "teachers", displayName: "Ben Youth", phone: "", email: "", household: "", notes: "", sheetColumns: { Brother: "Youth, Ben" }, createdAt: "2026-10-07T00:00:00.000Z", updatedAt: "2026-10-07T00:00:00.000Z" },
    ],
  };
  state = setYouthHome(state, { directoryId: "dir_home", member: "Ada", wanted: true }, deps());
  state = setYouthHome(state, { directoryId: "dir_home", member: "Ben", wanted: true }, deps());
  const visits = state.people.filter((person) => person.list === "youth");
  assert.equal(visits.length, 1);
  assert.equal(visits[0].youthRequest, true);
  assert.equal(visits[0].directoryId, "dir_home");
  assert.equal(visits[0].displayName, "Sample, Ada & Ben");
  state = setYouthHome(state, { directoryId: "dir_home", member: "Ada", wanted: false }, deps());
  assert.equal(state.people.filter((person) => person.list === "youth").length, 1);
  state = setYouthHome(state, { directoryId: "dir_home", member: "Ben", wanted: false }, deps());
  assert.equal(state.people.some((person) => person.list === "youth"), false);

  state = setYouthHome(state, { directoryId: "dir_home", member: "Ada", wanted: true }, deps());
  state.directory[0].memberCompanions = { ben: "Keeper, Anthony" };
  state.directory[0].memberVisits = { ben: [{ directoryId: "dir_keep", label: "Standing house" }] };
  state = setYouthDay(state, { directoryId: "dir_home", member: "Ben", date: "2026-10-21", youth: ["Youth, Ada", "Youth, Ben", "Youth, Cam"], householdId: "dir_other" });
  assert.deepEqual(state.directory[0].memberYouthDays.ben, [{ date: "2026-10-21", youth: ["Youth, Ada", "Youth, Ben"], visits: [{ directoryId: "dir_other", label: "Other, Cam" }] }]);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  state = setYouthDay(state, { directoryId: "dir_home", member: "Ben", date: "2026-10-21" });
  assert.deepEqual(state.directory[0].memberYouthDays.ben[0].youth, ["Youth, Ada", "Youth, Ben"]);
  assert.deepEqual(state.directory[0].memberYouthDays.ben[0].visits, [{ directoryId: "dir_other", label: "Other, Cam" }]);
  state = setYouthDay(state, { directoryId: "dir_home", member: "Ben", date: "2026-10-21", removeHouseholdId: "dir_other" });
  assert.deepEqual(state.directory[0].memberYouthDays.ben[0].visits, []);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  const view = presentState(state, "2026-10");
  assert.equal(view.directory[0].memberYouthHome.ada, true);
  assert.ok(view.calendarMarks["2026-10-21"].kinds.includes("with_youth"));
  assert.equal(view.people.filter((person) => person.list === "youth").length, 1);
  const kept = applyDirectory(state, [{ name: "Sample, Ada & Ben", members: ["Ada", "Ben"], address: "1 Example St", phone: "", email: "" }]);
  assert.equal(kept.directory[0].memberYouthHome.ada, true);
  assert.equal(kept.directory[0].memberYouthDays.ben[0].date, "2026-10-21");
  const cleared = setYouthDay(state, { directoryId: "dir_home", member: "Ben", date: "2026-10-21", remove: true });
  assert.equal(cleared.directory[0].memberYouthDays.ben, undefined);
  assert.throws(() => setYouthDay(state, { directoryId: "dir_home", member: "Ben", date: "October" }), /Choose a date/);
});

test("a temporary youth visit is monthly and leaves the standing companion alone", async () => {
  const home = {
    id: "dir_home",
    name: "Sample, Ada & Ben",
    members: ["Ada", "Ben"],
    address: "1 Example St",
    phone: "",
    email: "",
    memberCompanions: { ben: "Keeper, Anthony" },
    memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
  };
  let state = {
    ...emptyState(),
    directory: [home, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }],
    people: [{
      id: "per_visit",
      list: "youth",
      displayName: "Other, Cam",
      phone: "",
      email: "",
      household: "",
      notes: "",
      sheetColumns: { Brother: "Other, Cam", Assigned: "Youth, Pat | Sample, Ben" },
      createdAt: "2026-10-07T00:00:00.000Z",
      updatedAt: "2026-10-07T00:00:00.000Z",
    }],
  };
  state = addTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Pat",
    familyDirectoryId: "dir_other",
    month: "2026-10",
  });
  assert.throws(() => addTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Pat",
    familyDirectoryId: "dir_other",
    month: "2026-10",
  }), /already this month/);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.equal(state.people[0].sheetColumns.Assigned, "Youth, Pat | Sample, Ben");
  const october = state.temporaryVisits[0];
  assert.equal(october.month, "2026-10");
  assert.equal(october.adultName, "Sample, Ben");
  assert.equal(october.youthName, "Youth, Pat");
  assert.equal(october.familyName, "Other, Cam");
  assert.equal(october.done, false);
  state = scheduleTemporaryVisit(state, { id: october.id, date: "2026-10-21", time: "19:00" });
  assert.equal(state.temporaryVisits[0].meeting, "10/21 7:00 PM");
  assert.equal(state.temporaryVisits[0].meetingDate, "2026-10-21");
  assert.equal(state.temporaryVisits[0].meetingTime, "19:00");
  let view = presentState(state, "2026-10");
  assert.equal(view.temporaryVisits.length, 1);
  assert.equal(view.temporaryVisits[0].meetingTime, "19:00");
  assert.ok(view.calendarMarks["2026-10-21"].kinds.includes("temporary"));
  state = completeTemporaryVisit(state, { id: october.id });
  assert.equal(state.temporaryVisits[0].done, true);
  assert.equal(state.temporaryVisits[0].adultName, "Sample, Ben");
  assert.equal(state.temporaryVisits[0].youthName, "Youth, Pat");
  assert.equal(state.temporaryVisits[0].familyName, "Other, Cam");
  assert.equal(state.temporaryVisits[0].meeting, "10/21 7:00 PM");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.equal(state.directory[1].memberYouthHome.cam, true);
  assert.equal(state.people[0].sheetColumns.Assigned, "Youth, Pat | Sample, Ben");
  view = presentState(state, "2026-10");
  assert.equal(view.calendarMarks["2026-10-21"], undefined);
  state = assignTemporaryHousehold(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    month: "2026-10",
  });
  assert.equal(state.temporaryVisits.filter((row) => !row.done && row.familyDirectoryId === "dir_other" && row.month === "2026-10").length, 1);
  assert.equal(state.directory[1].memberYouthHome.cam, true);
  state = addTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Ada",
    familyDirectoryId: "dir_other",
    month: "2026-11",
  });
  assert.equal(state.temporaryVisits.length, 3);
  const november = state.temporaryVisits.find((row) => row.month === "2026-11");
  assert.equal(november.done, false);
  assert.equal(november.youthName, "Youth, Ada");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  const folder = await mkdtemp(path.join(tmpdir(), "portal-temp-"));
  const store = createStore(path.join(folder, "portal.json"));
  await store.write(state);
  const saved = await store.read();
  assert.equal(saved.temporaryVisits.length, 3);
  assert.equal(saved.temporaryVisits[0].done, true);
  assert.equal(saved.temporaryVisits.find((row) => row.month === "2026-11").month, "2026-11");
  assert.equal(saved.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.throws(() => scheduleTemporaryVisit(state, { id: "missing", date: "2026-11-02", time: "18:00" }), /Temporary visit not found/);
});

test("a household cannot be scheduled twice on the same day", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }, {
      id: "dir_second",
      name: "Second, Drew",
      members: ["Drew"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { drew: "Keeper, Anthony" },
      memberVisits: { drew: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }],
  };
  state = setTemporaryCompanion(state, { adultDirectoryId: "dir_home", adultMember: "Ben", youthName: "Youth, Pat", month: "2026-10" });
  state = assignTemporaryHousehold(state, { adultDirectoryId: "dir_home", adultMember: "Ben", householdId: "dir_other", month: "2026-10" });
  state = setTemporaryCompanion(state, { adultDirectoryId: "dir_second", adultMember: "Drew", youthName: "Youth, Ada", month: "2026-10" });
  state = assignTemporaryHousehold(state, { adultDirectoryId: "dir_second", adultMember: "Drew", householdId: "dir_other", month: "2026-10" });
  const first = state.temporaryVisits.find((row) => row.adultMember === "Ben" && row.familyDirectoryId === "dir_other");
  const second = state.temporaryVisits.find((row) => row.adultMember === "Drew" && row.familyDirectoryId === "dir_other");
  state = scheduleTemporaryVisit(state, { id: first.id, date: "2026-10-14", time: "19:30" });
  assert.throws(() => scheduleTemporaryVisit(state, { id: second.id, date: "2026-10-14", time: "19:30" }), /already scheduled that day/);
  assert.equal(state.temporaryVisits.find((row) => row.id === second.id).meetingDate, "");
  state = scheduleTemporaryVisit(state, { id: second.id, date: "2026-10-21", time: "19:30" });
  assert.equal(state.temporaryVisits.find((row) => row.id === second.id).meetingDate, "2026-10-21");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.equal(state.directory[1].memberYouthHome.cam, true);
});

test("a directory household is scheduled once, then another can be scheduled", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }, {
      id: "dir_extra",
      name: "Extra, Eve",
      members: ["Eve"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { eve: true },
    }],
  };
  state = setTemporaryCompanion(state, { adultDirectoryId: "dir_home", adultMember: "Ben", youthName: "Youth, Pat", month: "2026-10" });
  state = scheduleDirectoryTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    date: "2026-10-14",
    time: "19:00",
    month: "2026-10",
  });
  state = scheduleDirectoryTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_extra",
    date: "2026-10-14",
    time: "19:30",
    month: "2026-10",
  });
  const booked = state.temporaryVisits.filter((row) => row.familyName && row.meetingDate);
  assert.equal(booked.length, 2);
  assert.deepEqual(booked.map((row) => row.meeting), ["10/14 7:00 PM", "10/14 7:30 PM"]);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.throws(() => scheduleDirectoryTemporaryVisit(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    date: "2026-10-15",
    time: "18:00",
    month: "2026-10",
  }), /already this month/);
});

test("a temporary youth companion sits beside the standing companion", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }],
  };
  state = setTemporaryCompanion(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Pat",
    month: "2026-10",
  });
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.equal(state.temporaryVisits[0].youthName, "Youth, Pat");
  assert.equal(state.temporaryVisits[0].familyDirectoryId, "");
  state = setTemporaryCompanion(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Ada",
    month: "2026-10",
  });
  assert.equal(state.temporaryVisits.length, 1);
  assert.equal(state.temporaryVisits[0].youthName, "Youth, Ada");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  state = setTemporaryFamily(state, { id: state.temporaryVisits[0].id, familyDirectoryId: "dir_other" });
  assert.equal(state.temporaryVisits[0].familyName, "Other, Cam");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
  state = setTemporaryCompanion(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    youthName: "Youth, Ada",
    month: "2026-10",
    remove: true,
  });
  assert.equal(state.temporaryVisits.length, 0);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
});

test("a temporary household can be removed without touching the standing assignment", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: {
        ben: [
          { directoryId: "dir_keep", label: "Standing house" },
          { directoryId: "dir_extra", label: "Extra, House" },
        ],
      },
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }, {
      id: "dir_keep",
      name: "Standing house",
      members: ["Ann"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }, {
      id: "dir_extra",
      name: "Extra, House",
      members: ["Eve"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }],
  };
  assert.throws(() => assignTemporaryHousehold(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_keep",
    month: "2026-10",
  }), /not asked for a youth visit/);
  assert.equal(state.temporaryVisits.length, 0);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  state = assignTemporaryHousehold(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    month: "2026-10",
  });
  assert.equal(state.temporaryVisits[0].familyName, "Other, Cam");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house", "Extra, House"]);
  state = removeTemporaryHousehold(state, { id: state.temporaryVisits[0].id });
  assert.equal(state.temporaryVisits.length, 0);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house", "Extra, House"]);
  state = removeDirectoryVisit(state, { directoryId: "dir_home", member: "Ben", householdId: "dir_extra" });
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house"]);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
});

test("standing ministry households and people stay until changed and are not temporary visits", () => {
  const blank = { address: "", phone: "", email: "", memberCompanions: {}, memberVisits: {} };
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben & Mel",
      members: ["Ben", "Mel"],
      ...blank,
      memberCompanions: { ben: ["Keeper, Anthony", "Keeper, Sam"] },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }, {
      id: "dir_keep",
      name: "Standing house",
      members: ["Ann"],
      ...blank,
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      ...blank,
      memberYouthHome: { cam: true },
    }, {
      id: "dir_ada",
      name: "Example, Ada",
      members: ["Ada"],
      ...blank,
    }],
  };
  state = addDirectoryVisit(state, { directoryId: "dir_home", member: "Ben", householdId: "dir_other" });
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house", "Other, Cam"]);
  assert.deepEqual(state.directory[0].memberCompanions.ben, ["Keeper, Anthony", "Keeper, Sam"]);
  state = addMinistryPerson(state, { directoryId: "dir_home", member: "Ben", person: "Example, Ada" });
  state = addMinistryPerson(state, { directoryId: "dir_home", member: "Ben", person: "Ada Example" });
  assert.deepEqual(state.directory[0].memberMinistryPeople.ben, [{ directoryId: "dir_ada", member: "Ada", label: "Example, Ada" }]);
  assert.equal(state.temporaryVisits.length, 0);
  assert.throws(() => addMinistryPerson(state, { directoryId: "dir_home", member: "Ben", person: "Sample, Ben" }), /someone else/);
  state = assignTemporaryHousehold(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    month: "2026-10",
  });
  assert.equal(state.temporaryVisits[0].familyName, "Other, Cam");
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house", "Other, Cam"]);
  assert.deepEqual(state.directory[0].memberMinistryPeople.ben.map((item) => item.label), ["Example, Ada"]);
  assert.deepEqual(state.directory[0].memberCompanions.ben, ["Keeper, Anthony", "Keeper, Sam"]);
  const shown = presentState(state, "2026-10", { includePrivate: false });
  assert.equal(shown.directory[0].memberMinistryPeople.ben[0].label, "Example, Ada");
  assert.equal(shown.directory[0].address, "");
  state = removeMinistryPerson(state, { directoryId: "dir_home", member: "Ben", householdId: "dir_ada", person: "Ada", label: "Example, Ada" });
  assert.equal(state.directory[0].memberMinistryPeople.ben, undefined);
  assert.deepEqual(state.directory[0].memberVisits.ben.map((item) => item.label), ["Standing house", "Other, Cam"]);
  assert.equal(state.temporaryVisits.length, 1);
  assert.deepEqual(state.directory[0].memberCompanions.ben, ["Keeper, Anthony", "Keeper, Sam"]);
});

test("a consistent assignment can be scheduled each quarter and a finished temporary visit leaves it alone", () => {
  let state = {
    ...emptyState(),
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
      memberMinistryPeople: { ben: [{ directoryId: "dir_ada", member: "Ada", label: "Example, Ada" }] },
    }, {
      id: "dir_keep",
      name: "Standing house",
      members: ["Ann"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }, {
      id: "dir_ada",
      name: "Example, Ada",
      members: ["Ada"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }],
  };
  state = scheduleConsistentVisit(state, {
    directoryId: "dir_home",
    member: "Ben",
    kind: "household",
    targetId: "dir_keep",
    label: "Standing house",
    date: "2026-10-21",
    time: "19:00",
  });
  state = scheduleConsistentVisit(state, {
    directoryId: "dir_home",
    member: "Ben",
    kind: "person",
    targetId: "dir_ada",
    person: "Ada",
    label: "Example, Ada",
    date: "2026-11-04",
    time: "18:30",
  });
  assert.equal(state.directory[0].memberVisits.ben[0].meeting, "10/21 7:00 PM");
  assert.equal(state.directory[0].memberVisits.ben[0].label, "Standing house");
  assert.equal(state.directory[0].memberMinistryPeople.ben[0].scheduledDate, "2026-11-04");
  state = scheduleConsistentVisit(state, {
    directoryId: "dir_home",
    member: "Ben",
    kind: "person",
    targetId: "dir_ada",
    person: "Ada",
    label: "Example, Ada",
    date: "2026-11-04",
    time: "11:16:00",
  });
  assert.equal(state.directory[0].memberMinistryPeople.ben[0].meeting, "11/4 11:16 AM");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.equal(state.temporaryVisits.length, 0);
  const shown = presentState(state, "2026-10", { includePrivate: false, today: "2026-10-18" });
  assert.equal(shown.calendarMarks["2026-10-21"].kinds.includes("consistent"), true);
  assert.equal(shown.calendarMarks["2026-11-04"].kinds.includes("consistent"), true);
  state = logConsistentVisit(state, {
    directoryId: "dir_home",
    member: "Ben",
    kind: "household",
    targetId: "dir_keep",
    label: "Standing house",
    date: "2026-10-21",
  });
  assert.equal(state.directory[0].memberVisits.ben.length, 1);
  assert.equal(state.directory[0].memberVisits.ben[0].label, "Standing house");
  assert.equal(state.directory[0].memberVisits.ben[0].lastVisited, "2026-10-21");
  assert.equal(state.directory[0].memberVisits.ben[0].meeting, undefined);
  assert.equal(state.directory[0].memberMinistryPeople.ben[0].label, "Example, Ada");
  assert.equal(state.directory[0].memberMinistryPeople.ben[0].scheduledDate, "2026-11-04");
  state = assignTemporaryHousehold(state, {
    adultDirectoryId: "dir_home",
    adultMember: "Ben",
    householdId: "dir_other",
    month: "2026-10",
  });
  state = scheduleTemporaryVisit(state, { id: state.temporaryVisits[0].id, date: "2026-10-22", time: "19:00" });
  state = completeTemporaryVisit(state, { id: state.temporaryVisits[0].id });
  assert.equal(state.temporaryVisits[0].done, true);
  assert.equal(state.directory[0].memberVisits.ben[0].label, "Standing house");
  assert.equal(state.directory[0].memberVisits.ben[0].lastVisited, "2026-10-21");
  assert.equal(state.directory[0].memberMinistryPeople.ben[0].label, "Example, Ada");
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
});

test("every scheduled visit asks for a family notice two days before and the day before", () => {
  let state = {
    ...emptyState(),
    people: [{ id: "per_1", displayName: "Ada Example", phone: "", email: "", household: "", notes: "", sheetColumns: { Brother: "Example, Ada" }, createdAt: "2026-09-29T12:00:00.000Z", updatedAt: "2026-09-29T12:00:00.000Z" }],
    directory: [{
      id: "dir_home",
      name: "Sample, Ben",
      members: ["Ben"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { ben: "Keeper, Anthony" },
      memberVisits: { ben: [{ directoryId: "dir_keep", label: "Standing house" }] },
    }, {
      id: "dir_other",
      name: "Other, Cam",
      members: ["Cam"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: {},
      memberVisits: {},
      memberYouthHome: { cam: true },
    }],
  };
  state = setAppointment(state, "per_1", { date: "2026-10-14", time: "19:00", kind: "scheduled", place: "home" });
  state = setPersonContact(state, "per_1", { visitDate: { date: "2026-10-16", time: "18:30" } });
  state = setTemporaryCompanion(state, { adultDirectoryId: "dir_home", adultMember: "Ben", youthName: "Youth, Pat", month: "2026-10" });
  state = assignTemporaryHousehold(state, { adultDirectoryId: "dir_home", adultMember: "Ben", householdId: "dir_other", month: "2026-10" });
  state = scheduleTemporaryVisit(state, { id: state.temporaryVisits[0].id, date: "2026-10-21", time: "19:30" });
  let view = presentState(state, "2026-10");
  assert.equal(view.notifyMarks["2026-10-12"][0].kind, "appointment");
  assert.equal(view.notifyMarks["2026-10-12"][0].notified, false);
  assert.equal(view.notifyMarks["2026-10-13"][0].visitDate, "2026-10-14");
  assert.equal(view.notifyMarks["2026-10-14"].some((row) => row.kind === "appointment"), false);
  assert.equal(view.notifyMarks["2026-10-15"][0].kind, "youth-visit");
  assert.equal(view.notifyMarks["2026-10-19"][0].kind, "temporary");
  assert.equal(view.notifyMarks["2026-10-19"][0].adultName, "Sample, Ben");
  assert.equal(view.notifyMarks["2026-10-19"][0].companion, "Youth, Pat");
  assert.equal(view.notifyMarks["2026-10-20"][0].family, "Other, Cam");
  assert.equal(view.calendarMarks["2026-10-14"].kinds.includes("scheduled"), true);
  state = markVisitNotified(state, { kind: "appointment", id: "per_1" });
  state = markVisitNotified(state, { kind: "youth-visit", id: "per_1" });
  state = markVisitNotified(state, { kind: "temporary", id: state.temporaryVisits[0].id });
  view = presentState(state, "2026-10");
  assert.equal(view.notifyMarks["2026-10-12"], undefined);
  assert.equal(view.notifyMarks["2026-10-15"], undefined);
  assert.equal(view.notifyMarks["2026-10-19"], undefined);
  assert.equal(view.temporaryVisits[0].notified, true);
  state = setAppointment(state, "per_1", { date: "2026-10-22", time: "19:00", kind: "scheduled", place: "home" });
  view = presentState(state, "2026-10");
  assert.equal(view.notifyMarks["2026-10-20"].some((row) => row.kind === "appointment" && row.notified), false);
  assert.equal(view.notifyMarks["2026-10-12"], undefined);
  state = scheduleTemporaryVisit(state, { id: state.temporaryVisits[0].id, date: "2026-10-28", time: "19:30" });
  assert.equal(state.temporaryVisits[0].notified, false);
  assert.equal(state.directory[0].memberCompanions.ben, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.ben, [{ directoryId: "dir_keep", label: "Standing house" }]);
});

test("a reminder names the visit, the household, and the companion", () => {
  assert.equal(
    reminderMessage({
      name: "Greg",
      kind: "Ministering Visit",
      when: "10/21 7:00 PM",
      household: "Gillespie, Greg & Sara",
      individual: "Gillespie, Greg",
      companion: "Owens, Paxton",
    }),
    "Brother Greg. Friendly reminder you have a scheduled Ministering Visit on 10/21 7:00 PM with Gillespie, Greg & Sara and Gillespie, Greg. Your Companion for this will be Owens, Paxton.",
  );
  assert.equal(
    reminderMessage({
      name: "Ben",
      kind: "Youth Ministry",
      when: "10/14 7:30 PM",
      household: "Other, Cam",
      companion: "Youth, Pat",
    }),
    "Brother Ben. Friendly reminder you have a scheduled Youth Ministry on 10/14 7:30 PM with Other, Cam. Your Companion for this will be Youth, Pat.",
  );
});

test("a youth assignment keeps the logged visit date when another visit is scheduled", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Guest, Cam", list: "youth", sheetColumns: { Brother: "Guest, Cam" } }, ids);
  state = setPersonContact(state, "per_1", { visitDate: { date: "2026-10-22", time: "18:30" }, visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], undefined);
  state = setPersonContact(state, "per_1", { visitDate: { date: "2026-10-23", time: "18:30" }, visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], undefined);
  assert.equal(state.people[0].sheetColumns["Visit Date"], "10/23 6:30 PM");
  state = setPersonContact(state, "per_1", { visitDate: { date: "2026-07-14", time: "18:00" }, visitedOn: "2026-10-12" });
  state = setPersonContact(state, "per_1", { logVisit: true, visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], "7/14/2026");
  assert.equal(state.people[0].sheetColumns["Visit Date"], undefined);
  state = setPersonContact(state, "per_1", { visitDate: { date: "2026-10-20", time: "19:00" }, visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], "7/14/2026");
  assert.equal(state.people[0].sheetColumns["Visit Date"], "10/20 7:00 PM");
  const shown = presentState(state, "2026-10", { today: "2026-10-12" }).people[0];
  assert.equal(shown.lastVisited, "7/14/2026");
  assert.equal(shown.lastVisitedOn, "2026-07-14");
  assert.equal(shown.visitYearReset, false);
});

test("a ministering visit counts for one year and then returns to To Visit", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Sample, Ben", sheetColumns: { Brother: "Sample, Ben" } }, ids);
  state = setAppointment(state, "per_1", { date: "2025-10-12", time: "19:00", kind: "scheduled", place: "home" });
  state = setPersonStatus(state, "per_1", "Visited", { visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/12/2025");
  let   view = presentState(state, "2026-10", { today: "2026-10-11" });
  assert.equal(view.people[0].rosterStatusKey, "visited");
  assert.equal(view.people[0].visitYearReset, false);
  assert.equal(view.people[0].lastVisited, "10/12/2025");
  assert.equal(view.people[0].appointment, "");
  assert.equal(view.people[0].appointmentPlace, "");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/12/2025 7:00 PM");
  assert.equal(state.people[0].sheetColumns["Apt Place"], "Home");
  view = presentState(state, "2026-10", { today: "2026-10-12" });
  assert.equal(view.people[0].rosterStatusKey, "none");
  assert.equal(view.people[0].rosterStatus, "");
  assert.equal(view.people[0].visitYearReset, true);
  assert.equal(view.people[0].lastVisited, "10/12/2025");
  assert.equal(view.people[0].appointment, "");
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "10/12/2025 7:00 PM");
  state = setPersonStatus(state, "per_1", "Visited", { visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/12/2026");
  view = presentState(state, "2026-10", { today: "2026-10-12" });
  assert.equal(view.people[0].rosterStatusKey, "visited");
  assert.equal(view.people[0].visitYearReset, false);
  state = setPersonStatus(state, "per_1", "Visited", { visitedOn: "2026-10-12" });
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/12/2026");
  state = setPersonStatus(state, "per_1", "Reach Out");
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/12/2026");
  state = addPerson(state, { displayName: "Keeper, Anthony", sheetColumns: { Brother: "Keeper, Anthony", Status: "Visited" } }, ids);
  view = presentState(state, "2026-10", { today: "2026-10-12" });
  assert.equal(view.people[1].rosterStatusKey, "visited");
  assert.equal(view.people[1].visitYearReset, false);
  assert.equal(view.people[1].lastVisited, "");
  state = addPerson(state, {
    displayName: "Guest, Cam",
    list: "youth",
    sheetColumns: { Brother: "Guest, Cam", Status: "Visited", "Visited On": "10/12/2025" },
  }, ids);
  view = presentState(state, "2026-10", { today: "2026-10-12" });
  const youth = view.people.find((person) => person.list === "youth");
  assert.equal(youth.rosterStatusKey, "visited");
  assert.equal(youth.visitYearReset, false);
  assert.equal(youth.lastVisited, "10/12/2025");
});

test("a temporary companion lasts for one assignment visit", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Example, Ada", group: "priests", sheetColumns: { Brother: "Example, Ada", Companion: "Keeper, Anthony" } }, ids);
  state = addPerson(state, {
    displayName: "Guest, Cam",
    list: "youth",
    sheetColumns: { Brother: "Guest, Cam", Assigned: "Example, Ada | Keeper, Anthony", "Visit Date": "7/14 6:00 PM" },
  }, ids);
  state = setPersonContact(state, "per_2", { temporaryCompanion: "Sample, Bea", visitedOn: "2026-10-12" });
  assert.equal(state.people[1].sheetColumns["Temporary Companion"], "Sample, Bea");
  assert.equal(state.people[1].sheetColumns.Assigned, "Example, Ada | Keeper, Anthony");
  state = setPersonContact(state, "per_2", { logVisit: true, visitedOn: "2026-10-12" });
  assert.equal(state.people[1].sheetColumns["Visited On"], "7/14/2026");
  assert.equal(state.people[1].sheetColumns["Temporary Companion"], undefined);
  assert.equal(state.people[1].sheetColumns.Assigned, "Example, Ada | Keeper, Anthony");
  assert.equal(state.people[0].sheetColumns.Companion, "Keeper, Anthony");
  state = setPersonContact(state, "per_2", { temporaryCompanion: "Other, Cam", visitDate: { date: "2026-11-04", time: "19:00" }, visitedOn: "2026-10-12" });
  assert.equal(state.people[1].sheetColumns["Temporary Companion"], "Other, Cam");
  assert.equal(state.people[1].sheetColumns["Visit Date"], "11/4 7:00 PM");
  assert.equal(state.people[1].sheetColumns["Visited On"], "7/14/2026");
  state = setPersonStatus(state, "per_2", "Visited", { visitedOn: "2026-10-12" });
  assert.equal(state.people[1].sheetColumns["Temporary Companion"], undefined);
  assert.equal(state.people[1].sheetColumns.Assigned, "Example, Ada | Keeper, Anthony");
  assert.equal(state.people[1].sheetColumns["Visited On"], "7/14/2026");
});

test("aligning youth assignments leaves a teacher who is not on the list", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, { displayName: "Example, Ada", group: "priests", sheetColumns: { Brother: "Example, Ada", Companion: "Old, Companion" } }, ids);
  state = addPerson(state, {
    displayName: "Guest, Cam",
    list: "youth",
    phone: "555-0100",
    sheetColumns: { Brother: "Guest, Cam", Assigned: "Example, Ada | Old, Companion" },
  }, ids);
  state = addPerson(state, { displayName: "Youth, Pat", group: "teachers", sheetColumns: { Brother: "Youth, Pat", Companion: "Kept, Companion" } }, ids);
  state = addPerson(state, {
    displayName: "Other, Cam",
    list: "youth",
    sheetColumns: { Brother: "Other, Cam", Assigned: "Youth, Pat | Kept, Companion", "Visited On": "7/14/2026" },
  }, ids);
  state = alignYouthAssignments(state, {
    priests: [{ name: "Example, Ada", companion: "Keeper, Anthony", families: ["New, House"] }],
    teachers: [],
  }, ids);
  const ada = state.people.find((person) => person.displayName === "Example, Ada");
  const guest = state.people.find((person) => person.displayName === "Guest, Cam");
  const house = state.people.find((person) => person.displayName === "New, House");
  const pat = state.people.find((person) => person.displayName === "Youth, Pat");
  const other = state.people.find((person) => person.displayName === "Other, Cam");
  assert.equal(ada.sheetColumns.Companion, "Keeper, Anthony");
  assert.equal(guest, undefined);
  assert.equal(house.sheetColumns.Assigned, "Example, Ada | Keeper, Anthony");
  assert.equal(house.phone || "", "");
  assert.equal(pat.sheetColumns.Companion, "Kept, Companion");
  assert.equal(pat.group, "teachers");
  assert.equal(other.sheetColumns.Assigned, "Youth, Pat | Kept, Companion");
  assert.equal(other.sheetColumns["Visited On"], "7/14/2026");
});

test("a visited brother can take a directory companion without changing the assignment", () => {
  let state = emptyState();
  state = {
    ...state,
    people: [{
      id: "per_steven",
      displayName: "Locke, Steven",
      phone: "555-0100",
      email: "",
      household: "",
      notes: "",
      sheetColumns: {
        Brother: "Locke, Steven",
        Status: "Visited",
        "Visited On": "10/14/2026",
        Assigned: "Mark Lillenberg",
        Priesthood: "Priest",
      },
      createdAt: "2026-10-17T00:00:00.000Z",
      updatedAt: "2026-10-17T00:00:00.000Z",
    }],
    directory: [
      {
        id: "dir_locke",
        name: "Locke, Steven & Mandy",
        members: ["Steven"],
        memberCompanions: {},
        memberVisits: { steven: [{ directoryId: "dir_keep", label: "Standing house" }] },
        phone: "555-0199",
        address: "1 Example St",
      },
      {
        id: "dir_mark",
        name: "Lillenberg, Mark & Melodie",
        members: ["Mark"],
        memberCompanions: {},
      },
    ],
  };
  state = setDirectoryCompanion(state, { directoryId: "dir_locke", member: "Steven", companion: "Lillenberg, Mark" });
  assert.equal(state.directory[0].memberCompanions.steven, "Lillenberg, Mark");
  assert.equal(state.people[0].sheetColumns.Assigned, "Mark Lillenberg");
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/14/2026");
  assert.equal(state.people[0].phone, "555-0100");
  assert.equal(state.directory[0].phone, "555-0199");
  assert.equal(state.directory[0].address, "1 Example St");
  assert.deepEqual(state.directory[0].memberVisits.steven, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.deepEqual(state.directory[1].members, ["Mark"]);
});

test("a ministering card can state who visited and the date", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, {
    displayName: "Wang, Henry",
    sheetColumns: { Brother: "Wang, Henry", Priesthood: "Unordained", Companion: "Delahunty, Andy" },
  }, ids);
  state = setAppointment(state, "per_1", { date: "2026-10-01", time: "19:00", kind: "scheduled", place: "home" });
  state = recordMinisteringVisit(state, "per_1", { by: "Mark Lillenberg", date: "2026-10-14" }, ids);
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/14/2026");
  assert.equal(state.people[0].sheetColumns["Visited By"], "Mark Lillenberg");
  assert.equal(state.people[0].sheetColumns.Companion, "Delahunty, Andy");
  assert.equal(state.people[0].phone || "", "");
  assert.equal(state.people[0].email || "", "");
  assert.equal(state.outreachAttempts.length, 0);
  const view = presentState(state, "2026-10", { today: "2026-10-17" });
  assert.equal(view.people[0].rosterStatusKey, "visited");
  assert.equal(view.people[0].lastVisited, "10/14/2026");
  assert.equal(view.people[0].sheetColumns["Visited By"], "Mark Lillenberg");
  assert.equal(view.people[0].visitYearReset, false);
  state = logOutreach(state, {
    personId: "per_1",
    channel: "in_person",
    date: "2026-10-14",
    status: "contacted",
    by: "Mark Lillenberg",
  }, ids);
  state = updateOutreach(state, state.outreachAttempts[0].id, { by: "", channel: "text", date: "2026-10-14" });
  assert.equal(state.people[0].sheetColumns["Visited By"], "Mark Lillenberg");
  state = removeOutreach(state, state.outreachAttempts[0].id);
  assert.equal(state.outreachAttempts.length, 0);
  assert.equal(state.people[0].sheetColumns["Visited By"], "Mark Lillenberg");
  assert.equal(state.people[0].sheetColumns["Visited On"], "10/14/2026");
  state = recordMinisteringVisit(state, "per_1", { by: "Mark Lillenberg", date: "10/14/2026" }, ids);
  assert.equal(state.outreachAttempts.length, 0);
  assert.throws(() => recordMinisteringVisit(state, "per_1", { by: "", date: "2026-10-14" }, ids), /who visited/);
  assert.throws(() => recordMinisteringVisit(state, "per_1", { by: "Mark Lillenberg", date: "Wednesday" }, ids), /Visit date/);
  state = addPerson(state, { displayName: "Youth, Pat", group: "priests", sheetColumns: { Brother: "Youth, Pat" } }, ids);
  const youth = state.people.find((person) => person.displayName === "Youth, Pat");
  assert.throws(() => recordMinisteringVisit(state, youth.id, { by: "Mark Lillenberg", date: "2026-10-14" }, ids), /ministering brother/);
  assert.equal(state.people.find((person) => person.displayName === "Wang, Henry").sheetColumns.Companion, "Delahunty, Andy");
});

test("a visited brother with assigned presidency members does not ask who visited again", () => {
  const ids = deps();
  let state = emptyState();
  state = addPerson(state, {
    displayName: "Stephens, Kyle",
    sheetColumns: {
      Brother: "Stephens, Kyle",
      Assigned: "Tyler Sanders, Brad Conger",
      Status: "Scheduled",
      "Apt Place": "Home",
    },
  }, ids);
  state = setAppointment(state, "per_1", { date: "2026-12-02", time: "19:00", kind: "scheduled", place: "home" });
  state = recordMinisteringVisit(state, "per_1", { by: "", date: "2026-12-02", time: "19:00", place: "home" }, ids);
  assert.equal(state.people[0].sheetColumns.Status, "Visited");
  assert.equal(state.people[0].sheetColumns["Visited On"], "12/2/2026");
  assert.equal(state.people[0].sheetColumns["Visited By"], "Tyler Sanders, Brad Conger");
  assert.equal(state.people[0].sheetColumns.Assigned, "Tyler Sanders, Brad Conger");
  assert.equal(state.people[0].sheetColumns["Apt Date"], "12/2 7:00 PM");
  assert.equal(state.people[0].sheetColumns["Apt Place"], "Home");
  assert.equal(state.people[0].phone || "", "");
  assert.equal(state.people[0].email || "", "");
});

test("a text outreach starts with Brother and the last name and leaves visits alone", () => {
  assert.equal(spokenLastName("Mike Convey"), "Convey");
  assert.equal(spokenLastName("Convey, Mike"), "Convey");
  const outreach = "Brother Convey, The Prune Hill Elders Quorum Presidency would like to visit with you. Are you available any Wednesday around 7pm or Sunday before or after church? We are more than happy to stop by your house or meet at church.";
  assert.equal(textOutreachDraft("Mike Convey"), outreach);
  assert.equal(textOutreachDraft("Convey, Mike"), outreach);
  assert.equal(textMessageHref("(555) 010-2000", "Convey, Mike"), `sms:(555) 010-2000?&body=${encodeURIComponent(outreach)}`);
  assert.equal(textMessageHref("", "Convey, Mike"), "");
  const visit = { id: "vis_1", personId: "per_1", date: "2026-10-14", status: "completed", slotKey: "wed-1900", slotLabel: "7:00 pm" };
  let state = {
    ...emptyState(),
    people: [{ id: "per_1", displayName: "Mike Convey", sheetName: "Convey, Mike", phone: "", email: "", household: "", notes: "", sheetColumns: {}, createdAt: "2026-10-28T12:00:00.000Z", updatedAt: "2026-10-28T12:00:00.000Z" }],
    visits: [visit],
  };
  const before = state.visits;
  state = logOutreach(state, {
    personId: "per_1",
    channel: "text",
    date: "2026-10-28",
    status: "contacted",
    by: "Josh Owens",
    notes: outreach,
  }, deps());
  assert.equal(state.outreachAttempts[0].notes, outreach);
  assert.equal(state.outreachAttempts[0].channel, "text");
  assert.equal(state.visits, before);
  assert.equal(state.visits[0].date, "2026-10-14");
  assert.equal(state.visits[0].status, "completed");
  const rewritten = logOutreach(state, {
    personId: "per_1",
    channel: "text",
    date: "2026-05-11",
    status: "contacted",
    notes: "Can we meet this week?",
  }, deps());
  assert.equal(rewritten.outreachAttempts[1].notes, "Brother Convey, Can we meet this week?");
  assert.equal(rewritten.visits.length, 1);
  assert.equal(rewritten.visits[0].id, "vis_1");
  const call = logOutreach(state, {
    personId: "per_1",
    channel: "phone",
    date: "2026-05-04",
    status: "contacted",
  }, deps());
  assert.equal(call.outreachAttempts.at(-1).notes, "");
  assert.equal(call.visits.length, 1);
});

test("a youth leader outing is temporary and leaves the consistent companion and lists alone", async () => {
  const brother = (id, name, group = "") => ({
    id,
    displayName: name,
    sheetName: name,
    phone: "",
    email: "",
    household: "",
    notes: "",
    group,
    sheetColumns: { Brother: name },
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  });
  const directory = [
    {
      id: "dir_brook",
      name: "Brook",
      members: ["Glen"],
      address: "",
      phone: "",
      email: "",
      memberCompanions: { glen: "Keeper, Anthony" },
      memberVisits: { glen: [{ directoryId: "dir_keep", label: "Standing house" }] },
      memberMinistryPeople: { glen: [{ directoryId: "dir_lane", member: "Sue", label: "Lane, Sue" }] },
    },
    { id: "dir_ash", name: "Ash", members: ["Otis", "Ada"], address: "", phone: "", email: "", memberCompanions: {}, memberVisits: {}, memberMinistryPeople: {} },
    { id: "dir_lane", name: "Lane", members: ["Sue"], address: "", phone: "", email: "", memberCompanions: {}, memberVisits: {}, memberMinistryPeople: {} },
  ];
  let state = {
    ...emptyState(),
    youthLeadership: {
      priests: [{ name: "Glen Brook", phone: "", email: "" }],
      teachers: [],
    },
    people: [
      brother("per_glen", "Brook, Glen"),
      brother("per_dale", "Dale, Ira", "priests"),
      brother("per_fern", "Fern, Gale", "priests"),
      brother("per_ned", "Elm, Ned", "teachers"),
      brother("per_otto", "Fig, Otto", "teachers"),
      brother("per_other", "Other, Cam"),
    ],
    directory,
  };
  const consistent = JSON.parse(JSON.stringify(state.directory));
  const base = {
    personId: "per_glen",
    quorum: "priests",
    companions: ["Dale, Ira", "Fern, Gale"],
    householdId: "dir_ash",
    date: "2026-10-30",
    time: "18:30",
  };
  assert.throws(() => scheduleLeaderOuting(state, { ...base, personId: "per_other" }), /youth leader/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, companions: [] }), /one or two priests/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, companions: ["Dale, Ira", "Fern, Gale", "Elm, Ned"] }), /one or two priests/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, companions: ["Dale, Ira", "Elm, Ned"] }), /one or two priests/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, quorum: "teachers", companions: ["Elm, Ned", "Dale, Ira"] }), /one or two priests/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, personDirectoryId: "dir_lane", personMember: "Sue" }), /not both/);
  assert.throws(() => scheduleLeaderOuting(state, { ...base, householdId: "" }), /household or a person/);

  state = scheduleLeaderOuting(state, base);
  state = scheduleLeaderOuting(state, {
    personId: "per_glen",
    quorum: "teachers",
    companions: ["Ned Elm", "Otto Fig"],
    personDirectoryId: "dir_lane",
    personMember: "Sue",
    date: "2026-11-02",
    time: "19:00",
  });
  assert.throws(() => scheduleLeaderOuting(state, base), /already scheduled/);
  assert.equal(state.leaderOutings.length, 2);
  assert.equal(state.leaderOutings[0].meeting, "10/30 6:30 PM");
  assert.deepEqual(state.leaderOutings[0].companions, ["Dale, Ira", "Fern, Gale"]);
  assert.deepEqual(state.leaderOutings[0].visitedPeople, ["Ash, Otis", "Ash, Ada"]);
  assert.equal(state.leaderOutings[1].targetKind, "person");
  assert.equal(state.leaderOutings[1].targetLabel, "Lane, Sue");
  assert.deepEqual(state.leaderOutings[1].companions, ["Elm, Ned", "Fig, Otto"]);
  assert.deepEqual(state.directory, consistent);

  let view = presentState(state, "2026-10");
  assert.equal(view.leaderOutings.length, 2);
  assert.ok(view.calendarMarks["2026-10-30"].kinds.includes("outing"));
  assert.ok(view.calendarMarks["2026-11-02"].kinds.includes("outing"));

  const householdId = state.leaderOutings[0].id;
  state = completeLeaderOuting(state, { id: householdId, date: "2026-11-02" });
  assert.equal(state.leaderOutings[0].done, true);
  assert.equal(state.leaderOutings[0].doneOn, "2026-11-02");
  assert.equal(state.leaderOutings[0].quarter, "2026-4");
  assert.deepEqual(state.leaderOutings[0].visitors, ["Brook, Glen", "Dale, Ira", "Fern, Gale"]);
  assert.deepEqual(state.leaderOutings[0].visitedPeople, ["Ash, Otis", "Ash, Ada"]);
  assert.equal(state.leaderOutings[1].done, false);
  assert.deepEqual(state.directory, consistent);
  assert.equal(state.directory[0].memberCompanions.glen, "Keeper, Anthony");
  assert.deepEqual(state.directory[0].memberVisits.glen, [{ directoryId: "dir_keep", label: "Standing house" }]);
  assert.deepEqual(state.directory[0].memberMinistryPeople.glen, [{ directoryId: "dir_lane", member: "Sue", label: "Lane, Sue" }]);
  view = presentState(state, "2026-10");
  assert.equal(view.calendarMarks["2026-10-30"], undefined);
  assert.equal(view.leaderOutings[0].quarter, "2026-4");
  assert.deepEqual(view.leaderOutings[0].visitors, ["Brook, Glen", "Dale, Ira", "Fern, Gale"]);

  assert.throws(() => removeLeaderOuting(state, { id: householdId }), /stays on the record/);
  const openId = state.leaderOutings[1].id;
  state = removeLeaderOuting(state, { id: openId });
  assert.equal(state.leaderOutings.length, 1);
  assert.equal(state.leaderOutings[0].done, true);
  assert.deepEqual(state.directory, consistent);

  const folder = await mkdtemp(path.join(tmpdir(), "portal-outing-"));
  const store = createStore(path.join(folder, "portal.json"));
  await store.write(state);
  const saved = await store.read();
  assert.equal(saved.leaderOutings.length, 1);
  assert.equal(saved.leaderOutings[0].done, true);
  assert.equal(saved.leaderOutings[0].quarter, "2026-4");
  const recorded = stateFromRecord({ ...saved, extraSecret: "drop-me" });
  assert.equal(recorded.leaderOutings[0].id, saved.leaderOutings[0].id);
  assert.equal(recorded.extraSecret, undefined);
  assert.equal(recorded.directory[0].memberCompanions.glen, "Keeper, Anthony");
});

test("a minister temporary visit keeps the consistent companion and households", () => {
  const brother = (id, name) => ({
    id,
    displayName: name,
    sheetName: name,
    phone: "",
    email: "",
    household: "",
    notes: "",
    group: "",
    sheetColumns: { Brother: name },
    createdAt: "2026-10-01T00:00:00.000Z",
    updatedAt: "2026-10-01T00:00:00.000Z",
  });
  let state = {
    ...emptyState(),
    people: [brother("per_lane", "Lane, Sue"), brother("per_keeper", "Keeper, Anthony")],
    directory: [
      {
        id: "dir_lane",
        name: "Lane",
        members: ["Sue"],
        address: "",
        phone: "",
        email: "",
        memberCompanions: { sue: "Keeper, Anthony" },
        memberVisits: { sue: [{ directoryId: "dir_elm", label: "Elm" }] },
        memberMinistryPeople: {},
      },
      { id: "dir_elm", name: "Elm", members: ["Ned"], address: "", phone: "", email: "", memberCompanions: {}, memberVisits: {}, memberMinistryPeople: {} },
      { id: "dir_fig", name: "Fig", members: ["Otto"], address: "", phone: "", email: "", memberCompanions: {}, memberVisits: {}, memberMinistryPeople: {} },
    ],
  };
  const before = JSON.parse(JSON.stringify(state.directory));
  assert.throws(() => scheduleMinisterOuting(state, { personId: "per_lane", companion: "", householdId: "dir_fig", date: "2026-11-03", time: "10:15" }), /temporary companion/);
  assert.throws(() => scheduleMinisterOuting(state, { personId: "per_lane", companion: "Lane, Sue", householdId: "dir_fig", date: "2026-11-03", time: "10:15" }), /temporary companion/);
  assert.throws(() => scheduleMinisterOuting(state, { personId: "per_lane", companion: "Keeper, Anthony", householdId: "dir_fig", personDirectoryId: "dir_elm", personMember: "Ned", date: "2026-11-03", time: "10:15" }), /not both/);
  state = scheduleMinisterOuting(state, {
    personId: "per_lane",
    companion: "Anthony Keeper",
    householdId: "dir_fig",
    date: "2026-11-03",
    time: "10:15",
  });
  assert.equal(state.leaderOutings.length, 1);
  assert.equal(state.leaderOutings[0].quorum, "brother");
  assert.deepEqual(state.leaderOutings[0].companions, ["Keeper, Anthony"]);
  assert.equal(state.leaderOutings[0].targetLabel, "Fig");
  assert.deepEqual(state.directory, before);
  const view = presentState(state, "2026-11", { today: "2026-10-28" });
  assert.equal(view.leaderOutings[0].quorum, "brother");
  state = completeLeaderOuting(state, { id: state.leaderOutings[0].id, date: "2026-11-03" });
  assert.equal(state.leaderOutings[0].done, true);
  assert.deepEqual(state.leaderOutings[0].visitors, ["Lane, Sue", "Keeper, Anthony"]);
  assert.deepEqual(state.directory, before);
});

test("freeze keeps the member list and only Andy or Mark can turn it on", async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "portal-freeze-"));
  const store = createStore(path.join(directory, "portal.json"));
  const seed = {
    ...emptyState(),
    people: [{
      id: "per_1",
      displayName: "Ada Example",
      phone: "",
      email: "",
      household: "",
      notes: "",
      sheetColumns: { Brother: "Ada Example" },
      createdAt: "2026-10-01T00:00:00.000Z",
      updatedAt: "2026-10-01T00:00:00.000Z",
    }],
    directory: [{ id: "dir_ada", name: "Example", members: ["Ada"], phone: "", email: "", address: "" }],
  };
  await store.write(seed);
  const server = createPortalServer(store, {
    requireAuth: true,
    allow: parseAllowlist("mark@example.com,andy@example.com,leader@example.com"),
    env: {
      FREEZE_ENABLE_EMAILS: "mark@example.com,andy@example.com",
      FREEZE_DISABLE_EMAILS: "andy@example.com",
    },
    authenticate(request) {
      const header = String(request.headers.authorization || "");
      if (header === "Bearer mark") return "mark@example.com";
      if (header === "Bearer andy") return "andy@example.com";
      if (header === "Bearer leader") return "leader@example.com";
      throw new PortalError("Sign in required", 401);
    },
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const send = (token, path, body) => fetch(`${base}${path}`, {
    method: body ? "POST" : "GET",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: body ? JSON.stringify(body) : undefined,
  });
  try {
    const before = await store.read();
    assert.equal(before.frozen, false);
    const opened = await send("mark", "/api/state");
    assert.equal(opened.status, 200);
    const openView = await opened.json();
    assert.equal(openView.frozen, false);
    assert.equal(openView.freeze.canOpen, true);
    assert.equal(openView.freeze.canEnable, true);
    assert.equal(openView.freeze.canDisable, false);
    assert.equal(JSON.stringify(openView.freeze).includes("@"), false);
    const andyView = await (await send("andy", "/api/state")).json();
    assert.equal(andyView.freeze.canEnable, true);
    assert.equal(andyView.freeze.canDisable, true);
    const strangerOn = await send("leader", "/api/freeze", { on: true });
    assert.equal(strangerOn.status, 403);
    const andyOn = await send("andy", "/api/freeze", { on: true });
    assert.equal(andyOn.status, 200);
    const andyOff = await send("andy", "/api/freeze", { on: false });
    assert.equal(andyOff.status, 200);
    assert.deepEqual((await store.read()).people, seed.people);
    const frozen = await send("mark", "/api/freeze", { on: true });
    assert.equal(frozen.status, 200);
    const frozenView = await frozen.json();
    assert.equal(frozenView.frozen, true);
    assert.equal(frozenView.people[0].displayName, "Ada Example");
    assert.equal(frozenView.directory[0].name, "Example");
    const saved = await store.read();
    assert.equal(saved.frozen, true);
    assert.deepEqual(saved.people, seed.people);
    assert.deepEqual(saved.directory, seed.directory);
    const seen = await send("leader", "/api/state");
    const leaderView = await seen.json();
    assert.equal(leaderView.frozen, true);
    assert.equal(leaderView.freeze.canOpen, true);
    assert.equal(leaderView.freeze.canEnable, false);
    assert.equal(leaderView.freeze.canDisable, false);
    assert.equal(leaderView.people.length, 1);
    const status = await send("leader", "/api/people/per_1/status", { status: "Visited" });
    assert.equal(status.status, 403);
    const youth = await send("leader", "/api/youth/leadership", { priests: [], teachers: [] });
    assert.equal(youth.status, 403);
    const household = await send("leader", "/api/directory/member", { directoryId: "dir_ada", name: "Bea" });
    assert.equal(household.status, 403);
    const comment = await send("leader", "/api/comments", { targetType: "person", targetId: "per_1", body: "Still here", authorName: "Ada Example" });
    assert.equal(comment.status, 201);
    const markOff = await send("mark", "/api/freeze", { on: false });
    assert.equal(markOff.status, 403);
    const thawed = await send("andy", "/api/freeze", { on: false });
    assert.equal(thawed.status, 200);
    assert.equal((await thawed.json()).frozen, false);
    const after = await store.read();
    assert.equal(after.frozen, false);
    assert.deepEqual(after.people, seed.people);
    assert.deepEqual(after.directory, seed.directory);
    const visited = await send("leader", "/api/people/per_1/status", { status: "Visited" });
    assert.equal(visited.status, 200);
    const round = stateFromRecord({ ...seed, frozen: true });
    assert.equal(round.frozen, true);
    assert.equal(round.people[0].displayName, "Ada Example");
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
});
