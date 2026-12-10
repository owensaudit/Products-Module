import { compareAppointments } from "./appointment-order.js?v=2";
import { reminderMessage } from "./reminder.js?v=1";

const STATUS_LABELS = {
  not_contacted: "Not contacted",
  awaiting_reply: "Awaiting reply",
  replied: "Replied",
  scheduled: "Scheduled",
  completed: "Visit complete",
  declined: "Declined",
  reach_out: "Reach Out",
  driveby: "Drive by",
  no_response: "No Response",
  reschedule: "Re-Schedule",
  reschedule_visited: "Visited",
  visited: "Visited",
  none: "No status",
  moved: "Moved",
  mission: "Mission",
  do_not_contact: "Do Not Contact",
  not_interested: "Not Interested",
  no_contact_info: "No Contact Info",
};

const PRIESTHOOD_OFFICES = ["Unordained", "Deacon", "Teacher", "Priest", "Elder", "High Priest"];
const ROSTER_STATUS_ORDER = ["scheduled", "driveby", "reschedule", "reach_out", "none"];
const ARCHIVE_STATUS_ORDER = ["moved", "mission", "do_not_contact", "not_interested", "no_contact_info", "no_response", "declined", "visited"];

const WHO = { JO: "Josh Owens" };

const STATUS_ORDER = ["replied", "awaiting_reply", "not_contacted", "scheduled", "completed", "declined"];

const CHANNEL_LABELS = { text: "Text", phone: "Call", email: "Email", driveby: "Drive-by", in_person: "In person" };

function completeOutreachDate(value) {
  const raw = String(value || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(raw)) return "";
  const year = Number(raw.slice(0, 4));
  if (year < 1900 || year > 2100) return "";
  return raw;
}

const TEXT_OUTREACH_REST = "The Prune Hill Elders Quorum Presidency would like to visit with you. Are you available any Wednesday around 7pm or Sunday before or after church? We are more than happy to stop by your house or meet at church.";

function spokenLastName(name) {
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

function textOutreachGreeting(name) {
  const last = spokenLastName(name);
  return last ? `Brother ${last}, ` : "Brother, ";
}

function textMessageHref(phone, name, body = "") {
  const number = String(phone || "").trim();
  if (!number) return "";
  const message = String(body || "").trim() || `${textOutreachGreeting(name)}${TEXT_OUTREACH_REST}`;
  return `sms:${number}?&body=${encodeURIComponent(message)}`;
}

function smsNumber(phone) {
  const digits = String(phone || "").replace(/\D/g, "");
  if (digits.length === 10) return digits;
  if (digits.length === 11 && digits.startsWith("1")) return digits;
  return "";
}

function personBySpokenName(name) {
  const wanted = String(name || "").trim();
  if (!wanted) return null;
  return (state?.people || []).find((person) => directoryNameMatches(nameKey(person), wanted) || directoryNameMatches(person.displayName, wanted)) || null;
}

function phoneForName(name, explicit = "") {
  return smsNumber(explicit) || smsNumber(personBySpokenName(name)?.phone);
}

const SMS_GROUP_RECIPIENTS = 9;

function smsAddress(phone) {
  const digits = smsNumber(phone);
  const national = digits.length === 11 ? digits.slice(1) : digits;
  if (national.length !== 10) return "";
  return `${national.slice(0, 3)}-${national.slice(3, 6)}-${national.slice(6)}`;
}

function groupTextHref(numbers) {
  const addresses = numbers.map(smsAddress).filter(Boolean);
  if (!addresses.length) return "";
  const ios = typeof navigator !== "undefined" && /iPhone|iPad|iPod/i.test(navigator.userAgent || "");
  const list = addresses.join(",");
  if (ios) return `sms://open?addresses=${list}&body=`;
  return `sms:${list}?&body=`;
}

function directoryPhoneForName(name) {
  const needle = String(name || "").trim();
  if (!needle) return "";
  for (const entry of directoryEntries()) {
    if (!directoryNameMatches(entry.name, needle) && !directoryNameMatches(entry.household, needle)) continue;
    const phone = String(entry.record?.phone || "").trim();
    if (phone) return phone;
  }
  return "";
}

function directoryEmailForName(name) {
  const needle = String(name || "").trim();
  if (!needle) return "";
  for (const entry of directoryEntries()) {
    if (!directoryNameMatches(entry.name, needle) && !directoryNameMatches(entry.household, needle)) continue;
    const email = String(entry.record?.email || "").trim();
    if (email) return email;
  }
  return "";
}

function youthKnownContact(name) {
  const person = (state?.people || []).find((item) => directoryNameMatches(nameKey(item), name) || directoryNameMatches(item.displayName || "", name));
  return {
    phone: String(person?.phone || "").trim() || directoryPhoneForName(name),
    email: String(person?.email || "").trim() || directoryEmailForName(name),
  };
}

function editedContact(input, saved, phone = false) {
  if (!input || input.dataset.edited !== "1") return saved || "";
  return phone ? readPhoneField(input, saved) : String(input.value || "").trim();
}

function cardTextTarget(form) {
  const directoryForm = form?.dataset?.form === "directory-contact" || form?.dataset?.form === "directory-add" || form?.dataset?.form === "directory-temporary-schedule";
  if (directoryForm || page === "directory") {
    const entry = directoryFocusedEntry();
    const typed = form?.querySelector?.("[name=phone]")?.value?.trim()
      || document.querySelector("form[data-form='directory-contact'] [name=phone]")?.value?.trim()
      || "";
    if (form?.dataset?.form === "directory-add") {
      return { name: form.querySelector("[name=name]")?.value?.trim() || "", phone: form.querySelector("[name=phone]")?.value?.trim() || "" };
    }
    return { name: entry?.name || "", phone: typed || String(entry?.record?.phone || "").trim() };
  }
  const person = selectedPerson();
  const name = person ? nameKey(person) : "";
  const typed = document.querySelector("form[data-form='contact'] [name=phone]")?.value?.trim() || "";
  return { name, phone: typed || String(person?.phone || "").trim() || directoryPhoneForName(name) };
}

function quietAttrs() {
  return `autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" data-1p-ignore="true" data-lpignore="true" data-form-type="other"`;
}

function personCardTextLink() {
  const card = document.querySelector("#person-detail") || contactCard();
  return card?.querySelector("form[data-form='contact'] a[data-contact=text]") || null;
}

function openCardText() {
  const link = personCardTextLink();
  const current = link?.getAttribute("href") || "";
  if (current.startsWith("sms:")) {
    link.click();
    return;
  }
  const target = cardTextTarget();
  const href = textMessageHref(target.phone, target.name);
  if (!href.startsWith("sms:")) {
    showError(new Error("Add a phone number on the card before texting"));
    return;
  }
  const anchor = document.createElement("a");
  anchor.href = href;
  anchor.hidden = true;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
}

function saveOutreachAdd(row) {
  if (!row || row.dataset.saving === "1") return;
  const by = row.querySelector("[name=by]")?.value || "";
  const channel = row.querySelector("[name=channel]")?.value || "";
  const date = completeOutreachDate(row.querySelector("[name=date]")?.value || "");
  if (!channel || !date) return;
  const personId = row.dataset.personId;
  row.dataset.saving = "1";
  post("/api/outreach", {
    personId,
    by,
    channel,
    date,
    status: "contacted",
    notes: "",
  }).then((next) => {
    state = next;
    render();
  }).catch((error) => {
    delete row.dataset.saving;
    showError(error);
  });
}

function formatPhone(value) {
  const raw = String(value ?? "").trim();
  if (!raw) return "";
  const digits = raw.replace(/\D/g, "");
  const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
  if (national.length !== 10) return raw;
  return `(${national.slice(0, 3)}) ${national.slice(3, 6)}-${national.slice(6)}`;
}

const app = document.querySelector("#app");
const presidencyHost = document.querySelector("#presidency");
const notice = document.querySelector("#notice");
const monthInput = document.querySelector("#month");
const authorInput = document.querySelector("#author-name");
const revealInput = document.querySelector("#reveal-private");

let state = null;
let view = "people";
let statusFilter = "scheduled";
let archiveOpen = false;
let archiveChoicesFor = "";
let officeFilter = "all";
let search = "";
let dayFilter = "";
let viewAll = false;
let sentElderTexts = new Set();
let sentElderTextKey = "";
let notifyList = false;
let assigneeFilter = "";
let preserveListScroll = true;
let cardTrail = [];
let pendingListScroll = null;
let pendingWindowScroll = null;
let blankPlanFor = "";
const outreachPicks = new Set();
let focusReachOutDate = false;
let inbox = "";
let page = "elders";
let directoryFocus = null;
let directoryFilter = "all";
let directoryAdding = false;
let youthGroup = "priests";
let youthList = "all";
let selectedCompanionName = "";
let commentFor = "";
let editingCommentId = "";
let calendarMonth = new Date(new Date().getFullYear(), new Date().getMonth(), 1);
let selectedPersonId = null;
let cardSolo = false;
let selectedSlotId = null;
let detailForm = null;
let importPreview = null;
let importCsv = "";
let importFileName = "";
let importResult = null;
let authRequired = false;
let authToken = "";
let authUser = null;
let firebaseAuth = null;

if (authorInput) {
  authorInput.value = localStorage.getItem("mvp-author") || "";
  authorInput.addEventListener("change", () => {
    localStorage.setItem("mvp-author", authorInput.value.trim());
  });
}
if (revealInput) {
  revealInput.checked = sessionStorage.getItem("mvp-private") === "1";
  revealInput.addEventListener("change", () => {
    sessionStorage.setItem("mvp-private", revealInput.checked ? "1" : "0");
    refresh().catch(showError);
  });
}
if (monthInput) {
  monthInput.value = currentMonth();
  monthInput.addEventListener("change", () => {
    selectedSlotId = null;
    refresh().catch(showError);
  });
}

app.addEventListener("change", (event) => {
  const target = event.target;
  if (target instanceof HTMLInputElement && target.dataset.outreachPick === "1") {
    if (target.checked) outreachPicks.add(target.value);
    else outreachPicks.delete(target.value);
    const button = target.closest(".cell-table")?.querySelector("[data-action='delete-selected-outreach']");
    if (button) button.disabled = !target.closest(".cell-table").querySelector("[data-outreach-pick]:checked");
    return;
  }
  if (target.form?.dataset.form === "plan" && target.name === "kind") {
    syncPlanKind(target.form);
    return;
  }
  if (target instanceof HTMLInputElement && target.name === "place" && target.value === "driveby" && target.form?.dataset.form === "plan") {
    applyStatus(selectedPersonId, "Drive by");
    return;
  }
  if (target instanceof HTMLSelectElement && target.classList.contains("status-pill")) {
    if (target.value === "Mission") applyMission(target.dataset.personId, true);
    else applyStatus(target.dataset.personId, target.value);
    return;
  }
  if (target.form?.dataset.form === "directory-add" && target.name === "householdId") {
    const record = (state?.directory || []).find((row) => row.id === target.value);
    const form = target.form;
    const address = form.querySelector("[name=address]");
    const phone = form.querySelector("[name=phone]");
    const email = form.querySelector("[name=email]");
    if (address) address.value = record?.address || "";
    if (phone) phone.value = record?.phone ? formatPhone(record.phone) : "";
    if (email) email.value = record?.email || "";
    syncContactLinks(form);
    return;
  }
  if (target.form?.dataset.form === "leader-outing" && target.name === "quorum") {
    const form = target.form;
    for (const panel of form.querySelectorAll("[data-quorum-panel]")) {
      const open = panel.dataset.quorumPanel === target.value;
      panel.hidden = !open;
      for (const field of panel.querySelectorAll("select")) field.disabled = !open;
    }
    return;
  }
  if ((target.form?.dataset.form === "leader-outing" || target.form?.dataset.form === "minister-outing") && (target.name === "household" || target.name === "person")) {
    const otherName = target.name === "household" ? "person" : "household";
    const other = target.form.querySelector(`[name="${otherName}"]`);
    if (target.value && other) other.value = "";
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "temporary-youth") {
    post("/api/youth/temporary/companion", {
      adultDirectoryId: target.form.dataset.id,
      adultMember: target.form.dataset.member,
      youthName: target.value,
      month: currentMonth(),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "ministry-household") {
    const householdId = target.value;
    if (!householdId) return;
    post("/api/directory/visits", {
      directoryId: target.form.dataset.id,
      member: target.form.dataset.member,
      householdId,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "ministry-person") {
    const personName = target.value;
    if (!personName) return;
    post("/api/directory/ministry-person", {
      directoryId: target.form.dataset.id,
      member: target.form.dataset.member,
      person: personName,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "directory-companion") {
    if (!target.value) return;
    post("/api/directory/companion", {
      directoryId: target.form.dataset.id,
      member: target.form.dataset.member,
      companion: target.value,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "directory-home") {
    const householdId = target.value;
    const member = target.form.dataset.member;
    if (!householdId || householdId === target.form.dataset.id) return;
    post("/api/directory/move", {
      directoryId: target.form.dataset.id,
      member,
      householdId,
    }).then((next) => {
      state = next;
      directoryFocus = { directoryId: householdId, member };
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.directoryMan === "1") {
    if (!target.checked) return;
    post("/api/directory/man", {
      directoryId: target.dataset.id,
      member: target.dataset.member,
      man: true,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLInputElement && target.dataset.youthHome === "1") {
    post("/api/directory/youth-home", {
      directoryId: target.dataset.id,
      member: target.dataset.member,
      wanted: target.checked,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  const youthDay = target.closest?.("[data-youth-day]");
  if (youthDay && target instanceof HTMLSelectElement && target.dataset.youthSlot) {
    const youth = ["1", "2"].map((slot) => youthDay.querySelector(`[data-youth-slot="${slot}"]`)?.value.trim() || "").filter(Boolean);
    post("/api/directory/youth-day", {
      directoryId: youthDay.dataset.id,
      member: youthDay.dataset.member,
      date: youthDay.dataset.date,
      youth,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "youth-day-house") {
    const householdId = target.value;
    if (!householdId) return;
    post("/api/directory/youth-day", {
      directoryId: target.form.dataset.id,
      member: target.form.dataset.member,
      date: target.form.dataset.date,
      householdId,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "directory-temporary-schedule") {
    const show = Boolean(target.value);
    target.form.querySelectorAll("[data-follow]").forEach((field) => {
      field.hidden = !show;
      if ("required" in field) field.required = show;
    });
    if (show) target.form.querySelector("[name=date]")?.focus();
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "directory-assign") {
    if (target.name === "youth") {
      const companion = directoryCompanionFor(target.value);
      const field = target.form.querySelector("[name=companion]");
      if (field && companion) field.value = companion;
    }
    saveDirectoryAssignment(target.form);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "ministering-companion") {
    saveMinisteringCompanion(target.form);
    return;
  }
  if (target instanceof HTMLSelectElement && target.form?.dataset.form === "assign") {
    saveAssignment(target.form);
    return;
  }
  const editRow = target.closest?.("[data-outreach-edit]");
  if (editRow) {
    if (target instanceof HTMLSelectElement && target.name === "channel" && target.value === "text") openCardText();
    const by = editRow.querySelector("[name=by]").value;
    const channel = editRow.querySelector("[name=channel]").value;
    const date = completeOutreachDate(editRow.querySelector("[name=date]").value);
    if (target instanceof HTMLInputElement && target.name === "date" && !date) return;
    if (channel && date) {
      post(`/api/outreach/${editRow.dataset.id}`, { by, channel, date }).then((next) => {
        state = next;
        render();
      }).catch(showError);
    }
    return;
  }
  const addRow = target.closest?.("[data-outreach-add]");
  if (addRow) {
    if (target instanceof HTMLSelectElement && target.name === "channel" && target.value === "text") openCardText();
    if (target instanceof HTMLInputElement && target.name === "date" && !completeOutreachDate(target.value)) return;
    saveOutreachAdd(addRow);
    return;
  }
  if (target.closest?.("form[data-form='facts']")) {
    clearTimeout(contactTimer);
    saveContactFields();
    return;
  }
  if (!(target instanceof HTMLSelectElement)) return;
  if (target.dataset.action === "office") {
    officeFilter = target.value;
    notifyList = false;
    dayFilter = "";
    view = "people";
    clearYouthFocus();
    render();
  }
});

app.addEventListener("pointerdown", (event) => {
  const field = event.target;
  if (field instanceof HTMLInputElement && field.classList.contains("consistent-find-input")) field.removeAttribute("readonly");
  if (field instanceof HTMLTextAreaElement && field.classList.contains("quiet-field")) field.removeAttribute("readonly");
});

app.addEventListener("focusin", (event) => {
  const field = event.target;
  if (field instanceof HTMLTextAreaElement && field.classList.contains("quiet-field")) field.removeAttribute("readonly");
  if (!(field instanceof HTMLInputElement) || !field.classList.contains("consistent-find-input")) return;
  field.removeAttribute("readonly");
  showConsistentMatches(field);
});

if (window.visualViewport) {
  const moveConsistentMenu = () => {
    document.querySelectorAll(".consistent-matches:not([hidden])").forEach(placeConsistentMenu);
  };
  window.visualViewport.addEventListener("resize", moveConsistentMenu);
  window.visualViewport.addEventListener("scroll", moveConsistentMenu);
}

app.addEventListener("keydown", (event) => {
  const field = event.target;
  if (!(field instanceof HTMLInputElement) || !field.classList.contains("consistent-find-input") || event.key !== "Enter") return;
  event.preventDefault();
  const matches = [...field.closest(".consistent-find")?.querySelectorAll("button[data-action='consistent-pick']") || []];
  if (matches.length === 1) pickConsistent(matches[0]);
});

app.addEventListener("input", (event) => {
  const field = event.target;
  if (field instanceof HTMLInputElement && field.classList.contains("consistent-find-input")) {
    showConsistentMatches(field);
    return;
  }
  const area = event.target;
  if (!(area instanceof HTMLTextAreaElement)) return;
  area.dataset.caret = String(area.selectionStart);
  const typed = area.value.slice(0, area.selectionStart);
  const match = typed.match(/@([^@\n]*)$/);
  const menu = area.closest("form")?.querySelector(".mention-menu");
  if (!menu) return;
  if (!match) {
    menu.hidden = true;
    menu.innerHTML = "";
    return;
  }
  const query = match[1].toLowerCase();
  const people = mentionChoices().filter((member) => member.name.toLowerCase().includes(query));
  menu.hidden = people.length === 0;
  menu.innerHTML = people.map((member) => `<button type="button" data-action="mention" data-name="${esc(member.name)}">${esc(member.name)} <span class="muted">${esc(member.role)}</span></button>`).join("");
});

app.addEventListener("click", (event) => {
  const textLink = event.target.closest?.("a[data-contact=text]");
  if (textLink) {
    const href = textLink.getAttribute("href") || "";
    if (!href.startsWith("sms:")) {
      event.preventDefault();
      showError(new Error("Add a phone number on the card before texting"));
      return;
    }
    if (textLink.closest(".group-texts") && textLink.dataset.group != null) {
      sentElderTexts.add(Number(textLink.dataset.group));
      textLink.classList.add("sent");
      textLink.setAttribute("aria-pressed", "true");
      textLink.setAttribute("aria-label", `${textLink.textContent.trim()}, sent`);
    }
    return;
  }
  const pick = event.target.closest("[data-action='consistent-pick']");
  if (pick) {
    pickConsistent(pick);
    return;
  }
  if (!event.target.closest(".consistent-find")) {
    document.querySelectorAll(".consistent-matches").forEach((menu) => {
      menu.hidden = true;
      menu.innerHTML = "";
    });
  }
  if (event.target.closest("select, input, textarea, a.address-pill")) return;
  const reminderLink = event.target.closest("a[data-reminder]");
  if (reminderLink) {
    const href = reminderLink.getAttribute("href") || "";
    if (!href || href === "#") event.preventDefault();
    return;
  }
  const button = event.target.closest("[data-action]");
  if (!button) return;
  const action = button.dataset.action;
  if (action !== "show-notify" && action !== "confirm-notified") notifyList = false;
  if (action === "mention") {
    const area = button.closest("form")?.querySelector("textarea");
    if (!area) return;
    const caret = Number(area.dataset.caret ?? area.selectionStart);
    const name = button.dataset.name;
    const before = area.value.slice(0, caret).replace(/@([^@\n]*)$/, `@${name} `);
    const after = area.value.slice(caret);
    area.value = before + after;
    area.dataset.caret = String(before.length);
    area.focus();
    const menu = button.closest(".mention-menu");
    if (menu) {
      menu.hidden = true;
      menu.innerHTML = "";
    }
    return;
  } else if (action === "comment-for") {
    commentFor = button.dataset.name || "";
    render();
  } else if (action === "open-comment-person") {
    const person = state.people.find((item) => item.id === button.dataset.id);
    if (!person) return;
    page = person?.list === "youth" ? "youth" : "elders";
    inbox = "";
    selectedPersonId = person.id;
    archiveOpen = personIsArchived(person);
    archiveChoicesFor = "";
    statusFilter = "all";
    search = "";
    dayFilter = "";
    officeFilter = "all";
    assigneeFilter = "";
    viewAll = false;
    view = "people";
    detailForm = null;
    render();
    document.getElementById(`comment-${button.dataset.comment}`)?.scrollIntoView({ block: "nearest" });
  } else if (action === "view") {
    view = button.dataset.view;
    detailForm = null;
    render();
  } else if (action === "view-all") {
    if (page === "youth") youthList = "all";
    clearYouthFocus();
    viewAll = true;
    archiveOpen = false;
    archiveChoicesFor = "";
    statusFilter = "all";
    search = "";
    dayFilter = "";
    officeFilter = "all";
    assigneeFilter = "";
    view = "people";
    render();
  } else if (action === "show-people") {
    if (page === "youth") youthList = "visits";
    clearYouthFocus();
    viewAll = false;
    archiveOpen = false;
    archiveChoicesFor = "";
    statusFilter = "all";
    search = "";
    dayFilter = "";
    assigneeFilter = "";
    view = "people";
    const current = selectedPerson();
    if (current && personIsArchived(current)) selectedPersonId = null;
    render();
  } else if (action === "youth-list") {
    const nextList = button.dataset.list || "all";
    youthList = nextList === "temporary" ? "all" : nextList;
    viewAll = false;
    archiveOpen = false;
    archiveChoicesFor = "";
    statusFilter = "all";
    search = "";
    dayFilter = "";
    assigneeFilter = "";
    officeFilter = "all";
    clearYouthFocus();
    view = "people";
    render();
  } else if (action === "archive") {
    if (page === "youth" && youthList !== "scheduled") youthList = "visits";
    clearYouthFocus();
    viewAll = false;
    archiveOpen = !archiveOpen;
    statusFilter = "all";
    archiveChoicesFor = "";
    search = "";
    dayFilter = "";
    assigneeFilter = "";
    view = "people";
    const current = selectedPerson();
    if (current && personIsArchived(current) !== archiveOpen) selectedPersonId = null;
    render();
  } else if (action === "toggle-archive") {
    archiveChoicesFor = archiveChoicesFor === selectedPersonId ? "" : selectedPersonId;
    render();
  } else if (action === "mark-visited") {
    applyStatus(button.dataset.personId, "Visited", { keepView: true });
  } else if (action === "log-assignment-visit") {
    post(`/api/people/${button.dataset.id}/contact`, {
      logVisit: true,
      visitedOn: clientToday(),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "complete-temporary") {
    post("/api/youth/temporary/complete", { id: button.dataset.id }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "schedule-consistent") {
    const block = button.closest(".standing-ministry");
    const ready = [];
    const partial = [];
    for (const row of block?.querySelectorAll(".consistent-when") || []) {
      const date = row.querySelector("[name=date]")?.value || "";
      const time = row.querySelector("[name=time]")?.value || "";
      const label = row.dataset.label || "that visit";
      if (date && time) {
        ready.push({
          directoryId: block.dataset.id,
          member: block.dataset.member,
          kind: row.dataset.kind,
          targetId: row.dataset.target,
          person: row.dataset.person || "",
          label,
          date,
          time,
        });
      } else if (date || time) partial.push(label);
    }
    if (partial.length || !ready.length) {
      showError(new Error(partial.length ? "Add both a date and a time" : "Add a date and time"));
      return;
    }
    ready.reduce((chain, body) => chain.then(() => post("/api/directory/consistent/schedule", body)), Promise.resolve())
      .then(() => render())
      .catch(showError);
  } else if (action === "schedule-assignments") {
    const list = button.closest(".assignment-schedule-list");
    const ready = [];
    const partial = [];
    for (const row of list?.querySelectorAll("[data-assignment-schedule]") || []) {
      const date = row.querySelector("[name=date]")?.value || "";
      const time = row.querySelector("[name=time]")?.value || "";
      if (date && time) ready.push({ id: row.dataset.assignmentSchedule, date, time });
      else if (date || time) partial.push(row.dataset.assignmentSchedule);
    }
    if (partial.length || !ready.length) {
      showError(new Error(partial.length ? "Add both a date and a time" : "Add a date and time"));
      return;
    }
    ready.reduce((chain, row) => chain.then(() => post(`/api/people/${row.id}/contact`, {
      visitDate: { date: row.date, time: row.time },
      visitedOn: clientToday(),
    })), Promise.resolve())
      .then(() => render())
      .catch(showError);
  } else if (action === "complete-leader-outing") {
    post("/api/youth/leader-outing/complete", { id: button.dataset.id, date: clientToday() }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-leader-outing") {
    post("/api/youth/leader-outing/remove", { id: button.dataset.id }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "show-notify") {
    notifyList = true;
    viewAll = false;
    archiveOpen = false;
    archiveChoicesFor = "";
    dayFilter = "";
    statusFilter = "all";
    assigneeFilter = "";
    officeFilter = "all";
    search = "";
    clearYouthFocus();
    detailForm = null;
    view = "people";
    render();
  } else if (action === "confirm-notified") {
    post("/api/notify", { kind: button.dataset.kind, id: button.dataset.id }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "set-status") {
    if (button.dataset.status === "Mission") applyMission(button.dataset.personId);
    else applyStatus(button.dataset.personId, button.dataset.status);
  } else if (action === "filter") {
    viewAll = false;
    statusFilter = button.dataset.status;
    search = "";
    dayFilter = "";
    assigneeFilter = "";
    view = "people";
    clearYouthFocus();
    render();
  } else if (action === "open-companion") {
    const name = button.dataset.name || "";
    if (selectedCompanionName !== name || selectedPersonId) cardTrail.push(captureCard());
    selectedPersonId = null;
    directoryFocus = null;
    directoryAdding = false;
    selectedCompanionName = name;
    detailForm = null;
    view = "people";
    render();
    scrollYouthSelection();
  } else if (action === "open-name") {
    openLinkedName(button.dataset.name, {
      personId: button.dataset.person || "",
      directoryId: button.dataset.directory || "",
      member: button.dataset.member || "",
    });
  } else if (action === "open-notice") {
    openNoticeCard(button.dataset.person, button.dataset.name);
  } else if (action === "open-leader") {
    openLeaderCard(button.dataset.id);
  } else if (action === "group-text") {
    showError(new Error("Add a phone number before texting"));
  } else if (action === "card-back") {
    const spot = cardTrail.pop();
    if (spot) restoreCard(spot);
  } else if (action === "select-person") {
    const keepList = page === "youth" && Boolean(dayFilter);
    if (!keepList) {
      if (!cardSolo || selectedPersonId !== button.dataset.id) cardTrail.push(captureCard());
      cardSolo = true;
      selectedCompanionName = "";
      directoryFocus = null;
      directoryAdding = false;
    } else {
      cardTrail = [];
      cardSolo = false;
    }
    const pageTop = window.scrollY;
    selectedPersonId = button.dataset.id;
    view = "people";
    detailForm = null;
    render();
    if (!keepList) scrollYouthSelection();
    else {
      window.scrollTo(0, pageTop);
      requestAnimationFrame(() => window.scrollTo(0, pageTop));
    }
  } else if (action === "form") {
    if (button.dataset.form === "add-person") return;
    detailForm = button.dataset.form;
    render();
  } else if (action === "select-slot") {
    selectedSlotId = button.dataset.id;
    view = "month";
    detailForm = button.dataset.slotStatus === "open" ? "schedule-slot" : "visit";
    render();
  } else if (action === "show-month") {
    view = "month";
    const visit = selectedPerson()?.visits?.find((item) => item.status === "scheduled");
    if (visit) {
      if (monthInput) monthInput.value = visit.date.slice(0, 7);
      selectedSlotId = `${visit.date}:${visit.slotKey}`;
      refresh().catch(showError);
      return;
    }
    render();
  } else if (action === "cancel-visit") {
    post(`/api/visits/${button.dataset.id}/cancel`, {}).then(() => render()).catch(showError);
  } else if (action === "complete-visit") {
    post(`/api/visits/${button.dataset.id}/complete`, {}).then(() => render()).catch(showError);
  } else if (action === "edit-comment") {
    editingCommentId = button.dataset.id;
    render();
    document.querySelector(`form[data-form="edit-comment"] textarea`)?.focus();
  } else if (action === "cancel-edit") {
    editingCommentId = "";
    render();
  } else if (action === "resolve-comment") {
    post(`/api/comments/${button.dataset.id}/resolve`, {}).then(() => {
      editingCommentId = "";
      render();
    }).catch(showError);
  } else if (action === "delete-selected-outreach") {
    const ids = [...document.querySelectorAll(".cell-table [data-outreach-pick]:checked")].map((input) => input.value).filter(Boolean);
    if (!ids.length) return;
    const label = ids.length === 1 ? "Remove this outreach?" : `Remove ${ids.length} outreach rows?`;
    if (!confirm(label)) return;
    ids.reduce((job, id) => job.then(() => post(`/api/outreach/${id}/delete`, {})), Promise.resolve()).then((next) => {
      if (next) state = next;
      for (const id of ids) outreachPicks.delete(id);
      render();
    }).catch(showError);
  } else if (action === "delete-comment") {
    if (!confirm("Delete this comment?")) return;
    post(`/api/comments/${button.dataset.id}/delete`, {}).then(() => {
      if (editingCommentId === button.dataset.id) editingCommentId = "";
      render();
    }).catch(showError);
  } else if (action === "open-scheduled-adult") {
    cardTrail.push(captureCard());
    if (page === "youth") {
      directoryAdding = false;
      directoryFocus = { directoryId: button.dataset.id, member: button.dataset.member };
      selectedPersonId = null;
      selectedCompanionName = "";
      inbox = "";
      render();
      scrollYouthSelection();
      return;
    }
    page = "directory";
    directoryAdding = false;
    directoryFocus = { directoryId: button.dataset.id, member: button.dataset.member };
    cardSolo = true;
    inbox = "";
    render();
    scrollYouthSelection();
  } else if (action === "open-directory-person") {
    const nextFocus = { directoryId: button.dataset.id, member: button.dataset.member };
    const same = page === "directory" && cardSolo && directoryFocus?.directoryId === nextFocus.directoryId && directoryFocus?.member === nextFocus.member;
    if (!same) cardTrail.push(captureCard());
    page = "directory";
    directoryAdding = false;
    directoryFocus = nextFocus;
    cardSolo = true;
    inbox = "";
    render();
    scrollYouthSelection();
  } else if (action === "directory-add") {
    cardTrail.push(captureCard());
    directoryAdding = true;
    directoryFocus = null;
    cardSolo = true;
    render();
    scrollYouthSelection();
  } else if (action === "log-consistent-visit") {
    post("/api/directory/consistent/visit", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      kind: button.dataset.kind,
      targetId: button.dataset.target,
      person: button.dataset.person,
      label: button.dataset.label,
      date: clientToday(),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-ministry-person") {
    post("/api/directory/ministry-person/remove", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      householdId: button.dataset.household,
      person: button.dataset.person,
      label: button.dataset.label,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-directory-visit") {
    post("/api/directory/visits/remove", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      householdId: button.dataset.household,
      label: button.dataset.label,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-temporary-household") {
    post("/api/youth/temporary/household/remove", { id: button.dataset.id }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-temporary-youth") {
    post("/api/youth/temporary/companion", {
      adultDirectoryId: button.dataset.id,
      adultMember: button.dataset.member,
      youthName: button.dataset.name,
      month: currentMonth(),
      remove: true,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-companion") {
    post("/api/directory/companion", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      companion: button.dataset.name,
      remove: true,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-youth-visit") {
    post("/api/directory/youth-day", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      date: button.dataset.date,
      removeHouseholdId: button.dataset.household,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-youth-day") {
    post("/api/directory/youth-day", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
      date: button.dataset.date,
      remove: true,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
  } else if (action === "remove-directory-member") {
    if (!confirm("Remove this member from the directory?")) return;
    post("/api/directory/remove", {
      directoryId: button.dataset.id,
      member: button.dataset.member,
    }).then((next) => {
      state = next;
      directoryFocus = null;
      directoryAdding = false;
      render();
    }).catch(showError);
  } else if (action === "directory-filter") {
    directoryFocus = null;
    directoryAdding = false;
    cardSolo = false;
    cardTrail = [];
    const next = button.dataset.filter || "all";
    if (next === "all") {
      directoryFilter = "all";
      search = "";
    } else {
      directoryFilter = directoryFilter === next ? "all" : next;
    }
    render();
  } else if (action === "open-youth-assignment") {
    page = "youth";
    youthList = "assignments";
    archiveOpen = false;
    viewAll = false;
    assigneeFilter = "";
    dayFilter = "";
    search = "";
    statusFilter = "all";
    selectedPersonId = button.dataset.id;
    detailForm = null;
    directoryFocus = null;
    render();
  } else if (action === "clear-assignment") {
    post(`/api/people/${button.dataset.id}/delete`, {}).then(render).catch(showError);
  } else if (action === "reset") {
    if (confirm("Clear everyone, outreach, visits, and comments stored in this portal?")) {
      post("/api/reset", {}).then(() => {
        importPreview = null;
        importCsv = "";
        importResult = null;
        selectedPersonId = null;
        selectedSlotId = null;
        render();
      }).catch(showError);
    }
  }
});

app.addEventListener("submit", (event) => {
  const form = event.target;
  if (!(form instanceof HTMLFormElement)) return;
  event.preventDefault();
  const data = new FormData(form);
  const kind = form.dataset.form;
  if (kind === "directory-companion" || kind === "ministry-household" || kind === "ministry-person") {
    const matches = [...form.querySelectorAll(".consistent-matches button[data-action='consistent-pick']")];
    if (matches.length === 1) pickConsistent(matches[0]);
    return;
  }
  if (kind === "consistent-schedule") {
    post("/api/directory/consistent/schedule", {
      directoryId: form.dataset.id,
      member: form.dataset.member,
      kind: form.dataset.kind,
      targetId: form.dataset.target,
      person: form.dataset.person,
      label: form.dataset.label,
      date: data.get("date"),
      time: data.get("time"),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "directory-temporary-schedule") {
    const householdId = String(data.get("visit") || "");
    const date = String(data.get("date") || "");
    const time = String(data.get("time") || "");
    if (!householdId || !date || !time) {
      showError(new Error("Choose a household, a date, and a time"));
      return;
    }
    post("/api/youth/temporary/household/schedule", {
      adultDirectoryId: form.dataset.id,
      adultMember: form.dataset.member,
      householdId,
      date,
      time,
      month: currentMonth(),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "leader-outing") {
    const quorum = String(data.get("quorum") || "priests");
    const panel = form.querySelector(`[data-quorum-panel="${quorum}"]`);
    const companions = [...(panel?.querySelectorAll("select") || [])].map((field) => String(field.value || "").trim()).filter(Boolean);
    const householdId = String(data.get("household") || "").trim();
    const personValue = String(data.get("person") || "").trim();
    const [personDirectoryId, personMember] = personValue.split("|");
    const date = String(data.get("date") || "");
    const time = String(data.get("time") || "");
    if (!companions.length || !date || !time || (!householdId && !personValue) || (householdId && personValue)) {
      showError(new Error("Choose one or two companions, a household or a person, and a date and time"));
      return;
    }
    post("/api/youth/leader-outing", {
      personId: form.dataset.person,
      quorum,
      companions,
      householdId,
      personDirectoryId: personDirectoryId || "",
      personMember: personMember || "",
      date,
      time,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "minister-outing") {
    const companion = String(data.get("companion") || "").trim();
    const householdId = String(data.get("household") || "").trim();
    const personValue = String(data.get("person") || "").trim();
    const [personDirectoryId, personMember] = personValue.split("|");
    const date = String(data.get("date") || "");
    const time = String(data.get("time") || "");
    if (!companion || !date || !time || (!householdId && !personValue) || (householdId && personValue)) {
      showError(new Error("Choose a temporary companion, a household or a person, and a date and time"));
      return;
    }
    post("/api/ministering/temporary", {
      personId: form.dataset.person,
      companion,
      householdId,
      personDirectoryId: personDirectoryId || "",
      personMember: personMember || "",
      date,
      time,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "youth-day") {
    post("/api/directory/youth-day", {
      directoryId: form.dataset.id,
      member: form.dataset.member,
      date: data.get("date"),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "directory-companion") {
    const companion = String(data.get("companion") || "").trim();
    if (!companion) return;
    post("/api/directory/companion", {
      directoryId: form.dataset.id,
      member: form.dataset.member,
      companion,
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "directory-contact") {
    saveDirectoryContact();
    return;
  }
  if (kind === "directory-add") {
    const name = String(data.get("name") || "").trim();
    const householdId = String(data.get("householdId") || "").trim();
    const householdName = String(data.get("householdName") || "").trim();
    post("/api/directory/member", {
      name,
      householdId,
      address: data.get("address"),
      phone: data.get("phone"),
      email: data.get("email"),
      companion: data.get("companion"),
      visitHouseholdId: data.get("visit"),
      man: data.get("man") === "on",
    }).then((next) => {
      state = next;
      directoryAdding = false;
      const record = householdId
        ? (next.directory || []).find((row) => row.id === householdId)
        : (next.directory || []).find((row) => String(row.name).toLowerCase() === (householdName || name).toLowerCase());
      const member = (record?.members || []).find((item) => directoryPersonName(record, item).toLowerCase() === name.toLowerCase())
        || (record?.members || []).at(-1)
        || "";
      directoryFocus = record && member ? { directoryId: record.id, member } : null;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "directory-assign") {
    post("/api/directory/assign", {
      directoryId: form.dataset.id,
      youth: data.get("youth"),
      companion: data.get("companion"),
    }).then((next) => {
      state = next;
      render();
    }).catch(showError);
    return;
  }
  if (kind === "youth-companion") {
    saveYouthCompanion(selectedPersonId, data.get("companion")).catch(showError);
    return;
  }
  if (kind === "youth-meeting") {
    post(`/api/people/${selectedPersonId}/contact`, {
      meetingDate: { date: data.get("date"), time: data.get("time") },
    }).then(render).catch(showError);
    return;
  }
  if (kind === "assignment-visit") {
    const visit = {
      visitDate: { date: data.get("date"), time: data.get("time") },
      visitedOn: clientToday(),
    };
    if (form.querySelector("[name=temporaryCompanion]")) visit.temporaryCompanion = data.get("temporaryCompanion") || "";
    post(`/api/people/${form.dataset.id}/contact`, visit).then(render).catch(showError);
    return;
  }
  if (kind === "outreach") {
    post("/api/outreach", {
      personId: selectedPersonId,
      channel: data.get("channel"),
      date: data.get("date"),
      status: data.get("status") || "contacted",
      by: data.get("by"),
      notes: data.get("notes"),
    }).then(() => {
      detailForm = null;
      render();
    }).catch(showError);
  } else if (kind === "schedule" || kind === "schedule-slot") {
    const slotValue = kind === "schedule-slot" ? selectedSlotId : data.get("slot");
    const [date, slotKey] = String(slotValue || "").split(":");
    post("/api/schedule", {
      personId: kind === "schedule-slot" ? data.get("personId") : selectedPersonId,
      replyChannel: data.get("replyChannel"),
      replyDate: data.get("replyDate"),
      date,
      slotKey,
      notes: data.get("notes"),
    }).then((next) => {
      state = next;
      selectedPersonId = kind === "schedule-slot" ? data.get("personId") : selectedPersonId;
      selectedSlotId = slotValue;
      view = "month";
      detailForm = "visit";
      render();
    }).catch(showError);
  } else if (kind === "contact" || kind === "facts") {
    clearTimeout(contactTimer);
    saveContactFields();
  } else if (kind === "plan") {
    const date = String(data.get("date") || "");
    const plan = String(data.get("kind") || "");
    const time = String(data.get("time") || "");
    const place = String(data.get("place") || "");
    if (plan === "visited") {
      const by = String(data.get("by") || "").trim() || assignedVisitorNames().join(", ");
      if (!by) {
        showError(new Error("Choose who visited"));
        return;
      }
      const body = { date, by };
      if (time) body.time = time;
      if (place === "church" || place === "home" || place === "driveby") body.place = place;
      post(`/api/people/${selectedPersonId}/visited`, body).then(() => {
        blankPlanFor = "";
        render();
      }).catch(showError);
      return;
    }
    if (place === "driveby") {
      if (date && !time) {
        showError(new Error("Add a time for a scheduled appointment"));
        return;
      }
      const path = date ? `/api/people/${selectedPersonId}/appointment` : `/api/people/${selectedPersonId}/status`;
      const body = date ? { date, time, kind: plan, place } : { status: "Drive by" };
      post(path, body).then(() => {
        if (date) blankPlanFor = selectedPersonId;
        render();
      }).catch(showError);
      return;
    }
    if (!plan) {
      showError(new Error("Choose Reach out, Scheduled Appt, Re-Schedule, or Visited"));
      return;
    }
    if ((plan === "scheduled" || plan === "reschedule") && !time) {
      showError(new Error("Add a time for a scheduled appointment"));
      return;
    }
    if ((plan === "scheduled" || plan === "reschedule") && place !== "church" && place !== "home") {
      showError(new Error("Choose Church, Home, or Driveby"));
      return;
    }
    const path = plan === "reach_out" ? `/api/people/${selectedPersonId}/reach-out` : `/api/people/${selectedPersonId}/appointment`;
    const body = plan === "reach_out" ? { date } : { date, time, kind: plan, place };
    post(path, body).then(() => {
      blankPlanFor = selectedPersonId;
      render();
    }).catch(showError);
  } else if (kind === "comment") {
    const comment = {
      targetType: data.get("targetType"),
      targetId: data.get("targetId"),
      body: form.querySelector("textarea")?.value || "",
    };
    if (page === "youth") comment.quorum = "youth";
    post("/api/comments", comment).then(() => {
      detailForm = detailForm === "comment" ? null : detailForm;
      render();
    }).catch(showError);
  } else if (kind === "edit-comment") {
    post(`/api/comments/${data.get("id")}`, { body: form.querySelector("textarea")?.value || "" }).then(() => {
      editingCommentId = "";
      render();
    }).catch(showError);
  } else if (kind === "reply") {
    post("/api/comments", { parentId: data.get("parentId"), body: form.querySelector("textarea")?.value || "" }).then(() => {
      editingCommentId = "";
      render();
    }).catch(showError);
  } else if (kind === "import") {
    post("/api/import", {
      csv: importCsv,
      fileName: importFileName,
      kind: data.get("kind"),
      defaultChannel: data.get("defaultChannel"),
      mapping: mappingFromForm(data),
    }).then((next) => {
      importResult = next.importResult;
      state = next;
      view = "people";
      detailForm = null;
      render();
    }).catch(showError);
  }
});

app.addEventListener("input", (event) => {
  if (event.target.id === "search") {
    search = event.target.value;
    if (page === "directory" && directoryFocus && window.matchMedia("(max-width: 800px)").matches) {
      const caret = event.target.selectionStart;
      directoryFocus = null;
      render();
      const input = document.querySelector("#search");
      if (input) {
        input.focus();
        if (caret != null) input.setSelectionRange(caret, caret);
      }
    } else if (page === "directory") renderDirectoryList();
    else renderPeopleList();
  }
  if (event.target.closest?.("form[data-form='directory-add']")) {
    syncContactLinks(event.target.closest("form[data-form='directory-add']"));
    return;
  }
  if (page === "directory" && event.target.closest?.("form[data-form='directory-contact']")) {
    const contact = event.target.closest("form[data-form='directory-contact']");
    if (contact) syncContactLinks(contact);
    clearTimeout(contactTimer);
    contactTimer = setTimeout(saveDirectoryContact, 400);
    return;
  }
  if (commentField(event.target)) return;
  if (event.target.closest?.("form[data-form='contact'], form[data-form='facts'], .special-notes, .person-name")) {
    const contact = event.target.closest("form[data-form='contact']");
    if (contact) syncContactLinks(contact);
    clearTimeout(contactTimer);
    contactTimer = setTimeout(saveContactFields, 400);
  }
});

app.addEventListener("focusout", (event) => {
  const youthCompanion = event.target.closest?.("form[data-form='youth-companion'] [name=companion]");
  if (youthCompanion) {
    saveYouthCompanion(selectedPersonId, youthCompanion.value).catch(showError);
    return;
  }
  const companion = event.target.closest?.(".companion-input");
  if (companion) {
    const card = companion.closest(".ministering-card");
    const stay = event.relatedTarget instanceof Node && card?.contains(event.relatedTarget);
    saveYouthCompanion(companion.dataset.youthId, companion.value, { render: !stay }).catch(showError);
    if (stay) event.stopPropagation();
    return;
  }
  const assignment = event.target.closest?.("[data-assignment-id]");
  if (assignment) {
    saveAssignmentName(assignment.dataset.assignmentId, assignment.value).catch(showError);
    return;
  }
  if (page === "directory" && event.target.closest?.("form[data-form='directory-contact']")) {
    clearTimeout(contactTimer);
    saveDirectoryContact();
    return;
  }
  if (commentField(event.target)) return;
  if (!event.target.closest?.("form[data-form='contact'], form[data-form='facts'], .special-notes, .person-name")) return;
  clearTimeout(contactTimer);
  saveContactFields();
});

app.addEventListener("change", (event) => {
  const response = event.target.closest?.("[data-response-id]");
  if (response) {
    post(`/api/people/${response.dataset.responseId}/contact`, { response: response.checked ? "Responded" : "" }).then(render).catch(showError);
    return;
  }
  if (event.target.id === "csv-file") {
    const file = event.target.files?.[0];
    if (!file) return;
    importFileName = file.name;
    file.text().then((csv) => {
      importCsv = csv;
      return post("/api/import/preview", { csv, includePrivate: false });
    }).then((preview) => {
      importPreview = preview;
      importResult = null;
      render();
    }).catch(showError);
  }
});

start().catch(showError);

function currentMonth() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

function todayIso() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function showError(error) {
  notice.hidden = false;
  notice.textContent = error instanceof Error ? error.message : "Something went wrong";
  notice.scrollIntoView({ block: "nearest" });
}

function clearError() {
  notice.hidden = true;
  notice.textContent = "";
}

async function refresh() {
  const next = await api(`/api/state?month=${encodeURIComponent(monthValue())}&private=${privateOn() ? "1" : "0"}`);
  state = next;
  if (selectedPersonId && !state.people.some((person) => person.id === selectedPersonId)) selectedPersonId = null;
  render();
}

function changesAreFrozen(path) {
  if (state?.frozen !== true) return false;
  const clean = String(path || "").split("?")[0];
  if (clean === "/api/freeze" || clean === "/api/presidency" || clean === "/api/import/preview" || clean.startsWith("/api/comments")) return false;
  return true;
}

function post(path, body) {
  if (changesAreFrozen(path)) {
    const error = new Error("The portal is frozen");
    showError(error);
    return Promise.reject(error);
  }
  clearError();
  return api(path, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ ...body, month: monthValue(), includePrivate: privateOn() }),
  }).then((next) => {
    if (next.slots && next.people) state = next;
    return next;
  });
}

async function api(path, options) {
  const headers = { ...(options?.headers || {}) };
  if (authToken) headers.authorization = `Bearer ${authToken}`;
  const response = await fetch(path, { ...options, headers });
  const body = await response.json().catch(() => ({}));
  if (response.status === 401 && firebaseAuth?.currentUser) {
    authToken = await firebaseAuth.currentUser.getIdToken(true);
    headers.authorization = `Bearer ${authToken}`;
    const retry = await fetch(path, { ...options, headers });
    const retryBody = await retry.json().catch(() => ({}));
    if (!retry.ok) throw new Error(retryBody.error || "Request failed");
    return retryBody;
  }
  if (!response.ok) throw new Error(body.error || "Request failed");
  return body;
}

async function start() {
  const slowLoad = setTimeout(() => {
    if (state) return;
    const note = document.querySelector("#app .empty");
    if (note) note.textContent = "Still loading on this connection…";
  }, 8000);
  const config = await fetch("/api/config").then((response) => response.json()).catch(() => ({ auth: false }));
  authRequired = Boolean(config.auth);
  if (authRequired) await signIn(config.firebase);
  await refresh();
  clearTimeout(slowLoad);
}

async function signIn(firebaseConfig) {
  if (!firebaseConfig?.apiKey) throw new Error("Google sign-in is not configured");
  const { initializeApp } = await import("https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js");
  const { getAuth, GoogleAuthProvider, signInWithPopup, onAuthStateChanged, signOut } = await import("https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js");
  const auth = getAuth(initializeApp(firebaseConfig));
  firebaseAuth = auth;
  authUser = await new Promise((resolve) => {
    const stop = onAuthStateChanged(auth, (user) => {
      stop();
      resolve(user);
    });
  });
  if (!authUser) {
    document.querySelector("#sign-in").hidden = false;
    document.querySelector("#app").hidden = true;
    await new Promise((resolve, reject) => {
      document.querySelector("#google-sign-in").addEventListener("click", () => {
        signInWithPopup(auth, new GoogleAuthProvider()).then((result) => {
          authUser = result.user;
          resolve();
        }).catch(reject);
      }, { once: true });
    });
    document.querySelector("#sign-in").hidden = true;
    document.querySelector("#app").hidden = false;
  }
  authToken = await authUser.getIdToken();
  const signOutButton = document.querySelector("#sign-out");
  signOutButton.hidden = false;
  signOutButton.addEventListener("click", () => {
    signOut(auth).then(() => window.location.reload());
  });
}

function selectedPerson() {
  return state?.people.find((person) => person.id === selectedPersonId) || null;
}

function mappingFromForm(data) {
  const mapping = {};
  for (const field of ["name", "phone", "email", "household", "notes", "channel", "date", "status"]) {
    const value = data.get(`map-${field}`);
    if (value) mapping[field] = value;
  }
  return mapping;
}

let presidencySaveTimer = null;

function memberField(name) {
  const match = String(name).match(/^(?:name|phone|email)-member-(.+)$/);
  return match ? match[1] : "";
}

function saveYouthMember(id) {
  const person = state?.people?.find((item) => item.id === id);
  if (!person || !presidencyHost) return;
  const typedName = String(presidencyHost.querySelector(`[name="name-member-${id}"]`)?.value ?? "").trim();
  const phoneInput = presidencyHost.querySelector(`[name="phone-member-${id}"]`);
  const emailInput = presidencyHost.querySelector(`[name="email-member-${id}"]`);
  const phone = editedContact(phoneInput, person.phone, true);
  if (phoneInput?.dataset.edited === "1" && phoneInput.value !== phone) phoneInput.value = phone;
  const email = editedContact(emailInput, person.email);
  const payload = {};
  if (typedName && typedName !== nameKey(person)) payload.name = typedName;
  if (phone !== (person.phone || "")) payload.phone = phone;
  if (email !== (person.email || "")) payload.email = email;
  if (!Object.keys(payload).length) return;
  post(`/api/people/${id}/contact`, payload).then((next) => {
    state = next;
  }).catch(showError);
}

function youthFieldName(name) {
  return /^(name|phone|email)-(priests|teachers)-\d+$/.test(name);
}

function youthLeadershipFromForm() {
  const readQuorum = (quorum) => {
    const rows = state?.youthLeadership?.[quorum] || [];
    return rows.map((row, index) => ({
      name: String(presidencyHost?.querySelector(`[name="name-${quorum}-${index}"]`)?.value ?? row.name ?? "").trim(),
      phone: editedContact(presidencyHost?.querySelector(`[name="phone-${quorum}-${index}"]`), row.phone, true),
      email: editedContact(presidencyHost?.querySelector(`[name="email-${quorum}-${index}"]`), row.email),
    }));
  };
  return { priests: readQuorum("priests"), teachers: readQuorum("teachers") };
}

function saveYouthLeadership() {
  const payload = youthLeadershipFromForm();
  const current = state?.youthLeadership || {};
  const same = (quorum) => (payload[quorum] || []).every((row, index) => {
    const saved = current[quorum]?.[index] || {};
    return row.name === (saved.name || "") && row.phone === (saved.phone || "") && row.email === (saved.email || "");
  });
  if (same("priests") && same("teachers")) return;
  post("/api/youth/leadership", payload).then((next) => {
    state = next;
    syncPresidencyDropdowns();
  }).catch(showError);
}

function readPhoneField(input, fallback = "") {
  const formatted = formatPhone(input ? input.value : fallback);
  if (input && input.value !== formatted) input.value = formatted;
  return formatted;
}

function presidencyMembersFromForm() {
  return (state?.presidency || []).map((member, index) => ({
    name: String(presidencyHost?.querySelector(`[name="name-${index}"]`)?.value ?? member.name).trim(),
    phone: readPhoneField(presidencyHost?.querySelector(`[name="phone-${index}"]`), member.phone),
    email: String(presidencyHost?.querySelector(`[name="email-${index}"]`)?.value ?? "").trim(),
  }));
}

function syncPresidencyDropdowns() {
  const names = leaderNamesFor(selectedPerson());
  document.querySelectorAll("select[name='by']").forEach((select) => {
    const current = select.value;
    select.innerHTML = names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("");
    if ([...select.options].some((option) => option.value === current)) select.value = current;
  });
}

function savePresidencyNames() {
  const members = presidencyMembersFromForm();
  if (!members.length || members.some((member) => !member.name)) return;
  const unchanged = members.every((member, index) => {
    const current = state.presidency[index] || {};
    return member.name === current.name && member.phone === (current.phone || "") && member.email === (current.email || "");
  });
  if (unchanged) return;
  post("/api/presidency", { members }).then((next) => {
    state = next;
    syncPresidencyDropdowns();
  }).catch(showError);
}

presidencyHost?.addEventListener("input", (event) => {
  const name = event.target?.name || "";
  if (!(event.target instanceof HTMLInputElement) || !/^(name|phone|email)-/.test(name)) return;
  if (/^(phone|email)-/.test(name)) event.target.dataset.edited = "1";
  clearTimeout(presidencySaveTimer);
  const memberId = memberField(name);
  if (state?.frozen === true && (memberId || youthFieldName(name))) return;
  if (memberId) {
    presidencySaveTimer = setTimeout(() => saveYouthMember(memberId), 400);
    return;
  }
  presidencySaveTimer = setTimeout(youthFieldName(name) ? saveYouthLeadership : savePresidencyNames, 400);
});

presidencyHost?.addEventListener("focusout", (event) => {
  const name = event.target?.name || "";
  if (!(event.target instanceof HTMLInputElement) || !/^(name|phone|email)-/.test(name)) return;
  clearTimeout(presidencySaveTimer);
  const memberId = memberField(name);
  if (state?.frozen === true && (memberId || youthFieldName(name))) return;
  if (memberId) saveYouthMember(memberId);
  else if (youthFieldName(name)) saveYouthLeadership();
  else savePresidencyNames();
});

presidencyHost?.addEventListener("click", (event) => {
  const contact = event.target.closest(".pres-person");
  if (contact && !event.target.closest("button, a, input[name^='phone-'], input[name^='email-']")) {
    const key = contact.dataset.contact || "";
    openYouthContact = openYouthContact === key ? "" : key;
    for (const row of presidencyHost.querySelectorAll(".pres-person")) {
      row.classList.toggle("is-open", row.dataset.contact === openYouthContact);
    }
  }
  const toggle = event.target.closest("[data-action='toggle-youth-section']");
  if (toggle) {
    const id = toggle.dataset.section || "";
    if (openYouthSections.has(id)) openYouthSections.delete(id);
    else openYouthSections.add(id);
    render();
    return;
  }
  const comments = event.target.closest("[data-action='show-comments']");
  if (comments) {
    showMemberComments(comments.dataset.name || "", comments.dataset.which || "elders");
    return;
  }
  const button = event.target.closest("[data-action='show-assigned']");
  if (!button) return;
  const name = button.dataset.name || "";
  if (button.dataset.quorum === "priests" || button.dataset.quorum === "teachers") {
    page = "youth";
    youthGroup = button.dataset.quorum;
  }
  assigneeFilter = assigneeFilter === name ? "" : name;
  clearYouthFocus();
  notifyList = false;
  viewAll = false;
  archiveOpen = false;
  inbox = "";
  dayFilter = "";
  search = "";
  officeFilter = "all";
  statusFilter = assigneeFilter ? "scheduled" : "all";
  view = "people";
  const current = selectedPerson();
  if (!current || !personMatchesFilters(current)) {
    selectedPersonId = null;
    detailForm = null;
  }
  preserveListScroll = false;
  render();
  preserveListScroll = true;
});

presidencyHost?.addEventListener("submit", (event) => {
  event.preventDefault();
});

document.querySelector("#open-elders")?.addEventListener("click", () => openPage("elders"));
document.querySelector("#open-elders-title")?.addEventListener("click", () => openPage("elders"));
document.querySelector("[data-page-header='elders'] .eyebrow")?.addEventListener("click", () => openPage("elders"));
document.querySelector("#open-youth")?.addEventListener("click", () => openPage("youth"));
document.querySelector("#open-youth-title")?.addEventListener("click", () => openPage("youth"));
document.querySelector("[data-page-header='youth'] .eyebrow")?.addEventListener("click", () => openPage("youth"));
document.querySelector("#open-directory")?.addEventListener("click", () => openPage("directory"));

document.querySelector("#open-freeze")?.addEventListener("click", (event) => {
  event.stopPropagation();
  if (!state) return;
  const panel = document.querySelector("#freeze-panel");
  setFreezeOpen(Boolean(panel?.hidden));
});

document.addEventListener("click", (event) => {
  const panel = document.querySelector("#freeze-panel");
  if (!panel || panel.hidden) return;
  if (event.target.closest("#freeze-panel, #open-freeze")) return;
  setFreezeOpen(false);
});

document.querySelector("#freeze-toggle")?.addEventListener("click", () => {
  const toggle = document.querySelector("#freeze-toggle");
  if (!toggle || toggle.disabled) return;
  post("/api/freeze", { on: toggle.dataset.on === "true" }).then((next) => {
    state = next;
    render();
    setFreezeOpen(true);
  }).catch(showError);
});

function inboxMessages(which = inbox) {
  if (which === "youth") return state?.youthOpenMessages || [];
  return state?.openMessages || [];
}

function openPage(next) {
  if (page === next) return;
  cardTrail = [];
  page = next;
  youthList = "all";
  selectedPersonId = null;
  detailForm = null;
  inbox = "";
  commentFor = "";
  search = "";
  statusFilter = next === "elders" ? "scheduled" : "all";
  archiveOpen = false;
  viewAll = false;
  notifyList = false;
  assigneeFilter = "";
  dayFilter = "";
  view = "people";
  cardSolo = false;
  if (next === "youth") officeFilter = "all";
  if (next !== "directory") {
    directoryFocus = null;
    directoryAdding = false;
  }
  render();
}

document.querySelector("#month-calendar")?.addEventListener("click", (event) => {
  const control = event.target.closest("[data-action]");
  if (!control) return;
  if (control.dataset.action === "shift-month") {
    calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + Number(control.dataset.delta), 1);
    if (page === "youth" && youthList === "scheduled") render();
    else renderCalendar();
    return;
  }
  if (control.dataset.action === "open-day") openCalendarDay(control.dataset.date);
});

let contactTimer = null;

function contactCard() {
  return document.querySelector(".layout .card:last-child");
}

function commentField(node) {
  return node instanceof Element
    ? node.closest("form[data-form='comment'], form[data-form='reply'], form[data-form='edit-comment']")
    : null;
}

function readCommentDraft() {
  const field = document.activeElement;
  const form = commentField(field);
  if (!(field instanceof HTMLTextAreaElement) || !form) return null;
  return {
    kind: form.dataset.form || "",
    targetId: form.querySelector("[name=targetId]")?.value || "",
    parentId: form.querySelector("[name=parentId]")?.value || "",
    id: form.querySelector("[name=id]")?.value || "",
    value: field.value,
    start: field.selectionStart,
    end: field.selectionEnd,
  };
}

function restoreCommentDraft(draft) {
  if (!draft) return;
  const form = [...document.querySelectorAll(`form[data-form="${draft.kind}"]`)].find((item) => {
    const targetId = item.querySelector("[name=targetId]")?.value || "";
    const parentId = item.querySelector("[name=parentId]")?.value || "";
    const id = item.querySelector("[name=id]")?.value || "";
    return targetId === draft.targetId && parentId === draft.parentId && id === draft.id;
  });
  const field = form?.querySelector("textarea");
  if (!(field instanceof HTMLTextAreaElement)) return;
  field.value = draft.value;
  field.focus({ preventScroll: true });
  if (typeof draft.start === "number" && typeof draft.end === "number") field.setSelectionRange(draft.start, draft.end);
}

function readContactDraft() {
  const card = contactCard();
  const field = document.activeElement;
  if (!card || !field || !card.contains(field)) return null;
  if (!field.closest?.("form[data-form='contact'], form[data-form='facts'], .special-notes, .person-name")) return null;
  return {
    personId: selectedPersonId,
    field: field.name || "",
    name: card.querySelector("[name=name]")?.value ?? "",
    notes: card.querySelector(".special-notes [name=notes]")?.value ?? "",
    phone: card.querySelector("form[data-form='contact'] [name=phone]")?.value ?? "",
    email: card.querySelector("form[data-form='contact'] [name=email]")?.value ?? "",
    household: card.querySelector("form[data-form='contact'] [name=household]")?.value ?? "",
    address: card.querySelector("form[data-form='contact'] [name=address]")?.value ?? "",
    priesthood: card.querySelector("form[data-form='facts'] [name=priesthood]")?.value ?? "",
    start: field.selectionStart,
    end: field.selectionEnd,
  };
}

function restoreContactDraft(draft) {
  if (!draft || draft.personId !== selectedPersonId) return;
  const card = contactCard();
  if (!card) return;
  const name = card.querySelector("[name=name]");
  const notes = card.querySelector(".special-notes [name=notes]");
  const phone = card.querySelector("form[data-form='contact'] [name=phone]");
  const email = card.querySelector("form[data-form='contact'] [name=email]");
  const household = card.querySelector("form[data-form='contact'] [name=household]");
  const address = card.querySelector("form[data-form='contact'] [name=address]");
  const priesthood = card.querySelector("form[data-form='facts'] [name=priesthood]");
  if (name) name.value = draft.name;
  if (notes) notes.value = draft.notes;
  if (phone) phone.value = draft.phone;
  if (email) email.value = draft.email;
  if (household) household.value = draft.household;
  if (address) address.value = draft.address;
  if (priesthood) priesthood.value = draft.priesthood;
  const field = draft.field === "notes"
    ? card.querySelector(".special-notes [name=notes]")
    : card.querySelector(`[name="${CSS.escape(draft.field)}"]`);
  if (field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement || field instanceof HTMLSelectElement) {
    field.focus();
    if ((field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement) && typeof draft.start === "number" && typeof draft.end === "number") {
      field.setSelectionRange(draft.start, draft.end);
    }
  }
  const contact = card.querySelector("form[data-form='contact']");
  if (contact) syncContactLinks(contact);
}

function saveYouthCompanion(youthId, companion, options = {}) {
  const youth = (state?.people || []).find((person) => person.id === youthId);
  if (!youth) return Promise.resolve();
  const next = String(companion || "").trim();
  const current = ministeringCompanionValue(youth, ministeringForYouth(nameKey(youth)).families);
  if (next === current) return Promise.resolve();
  const families = ministeringForYouth(nameKey(youth)).families;
  const saved = post(`/api/people/${youthId}/contact`, { companion: next }).then(async () => {
    for (const family of families) {
      const assigned = [nameKey(youth)];
      if (next) assigned.push(next);
      await post(`/api/people/${family.id}/contact`, { assigned });
    }
  });
  return options.render === false ? saved : saved.then(render);
}

function saveAssignmentName(personId, name) {
  const person = (state?.people || []).find((item) => item.id === personId);
  const next = String(name || "").trim();
  if (!person || !next || next === nameKey(person)) return Promise.resolve();
  return post(`/api/people/${personId}/contact`, { name: next }).then(render);
}

function saveDirectoryAssignment(form) {
  const youth = form.querySelector("[name=youth]")?.value.trim() || "";
  if (!youth) return;
  const companion = form.querySelector("[name=companion]")?.value.trim() || "";
  post("/api/directory/assign", {
    directoryId: form.dataset.id,
    youth,
    companion,
  }).then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function readDirectoryDraft() {
  if (page !== "directory") return null;
  const card = contactCard();
  const field = document.activeElement;
  if (!card || !field || !card.contains(field)) return null;
  if (!field.closest("form[data-form='directory-contact']")) return null;
  return {
    id: directoryFocus?.directoryId || "",
    member: directoryFocus?.member || "",
    field: field.name || "",
    address: card.querySelector("[name=address]")?.value ?? "",
    phone: card.querySelector("[name=phone]")?.value ?? "",
    email: card.querySelector("[name=email]")?.value ?? "",
    start: field.selectionStart,
    end: field.selectionEnd,
  };
}

function restoreDirectoryDraft(draft) {
  if (!draft || draft.id !== directoryFocus?.directoryId || draft.member !== directoryFocus?.member) return;
  const card = contactCard();
  if (!card) return;
  const address = card.querySelector("[name=address]");
  const phone = card.querySelector("[name=phone]");
  const email = card.querySelector("[name=email]");
  if (address) address.value = draft.address;
  if (phone) phone.value = draft.phone;
  if (email) email.value = draft.email;
  const form = card.querySelector("form[data-form='directory-contact']");
  if (form) syncContactLinks(form);
  const field = card.querySelector(`[name="${draft.field}"]`);
  if (!(field instanceof HTMLInputElement) && !(field instanceof HTMLTextAreaElement)) return;
  field.focus();
  if (typeof draft.start === "number" && typeof draft.end === "number") field.setSelectionRange(draft.start, draft.end);
}

function saveDirectoryContact() {
  const card = contactCard();
  const entry = directoryFocusedEntry();
  if (!card || !entry || page !== "directory") return;
  const record = entry.record;
  const address = card.querySelector("[name=address]")?.value.trim() ?? "";
  const phoneInput = card.querySelector("[name=phone]");
  const phone = formatPhone(phoneInput?.value ?? "");
  const email = card.querySelector("[name=email]")?.value.trim() ?? "";
  const same = address === String(record.address || "").trim()
    && phone === String(record.phone || "").trim()
    && email === String(record.email || "").trim();
  if (same) return;
  const members = (record.members || []).map((member) => directoryPersonName(record, member)).join("\n");
  post("/api/directory/household", {
    directoryId: record.id,
    name: record.name,
    members,
    address,
    phone,
    email,
  }).then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function saveContactFields() {
  const card = contactCard();
  if (!card || !selectedPersonId) return;
  const nameInput = card.querySelector("[name=name]");
  const typedName = nameInput?.value.trim() ?? "";
  const notes = card.querySelector(".special-notes [name=notes]")?.value.trim() ?? "";
  const phoneInput = card.querySelector("form[data-form='contact'] [name=phone]");
  const phone = formatPhone(phoneInput?.value ?? "");
  if (phoneInput && phoneInput.value !== phone) phoneInput.value = phone;
  const email = card.querySelector("form[data-form='contact'] [name=email]")?.value.trim() ?? "";
  const householdInput = card.querySelector("form[data-form='contact'] [name=household]");
  const addressInput = card.querySelector("form[data-form='contact'] [name=address]");
  const household = householdInput ? householdInput.value.trim() : "";
  const address = addressInput ? addressInput.value.trim() : "";
  const priesthood = card.querySelector("form[data-form='facts'] [name=priesthood]")?.value.trim() ?? "";
  const person = selectedPerson();
  const currentName = person ? nameKey(person) : "";
  if (!typedName && nameInput && currentName) nameInput.value = currentName;
  const payload = { notes, phone, email, priesthood };
  if (householdInput) payload.household = household;
  if (addressInput) payload.address = address;
  if (typedName && typedName !== currentName) payload.name = typedName;
  const sameHousehold = !householdInput || household === (person?.household || "");
  const sameAddress = !addressInput || address === (person?.sheetColumns?.Address || "");
  if (person && !payload.name && sameHousehold && sameAddress && notes === (person.notes || "") && phone === (person.phone || "") && email === (person.email || "") && priesthood === (person.priesthood || "")) return;
  post(`/api/people/${selectedPersonId}/contact`, payload).then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function render() {
  if (!elderTextScreen()) {
    sentElderTexts = new Set();
    sentElderTextKey = "";
  }
  if (youthList === "temporary") youthList = "all";
  if (youthList !== "companions") selectedCompanionName = "";
  if (blankPlanFor && blankPlanFor !== selectedPersonId) blankPlanFor = "";
  if (inbox && !inboxMessages().length) inbox = "";
  const contactDraft = readContactDraft();
  const commentDraft = readCommentDraft();
  renderPageChrome();
  renderPresidency();
  renderCalendar();
  if (!state) {
    app.innerHTML = `<p class="empty">Loading the portal…</p>`;
    return;
  }
  if (inbox) {
    app.innerHTML = commentsView();
    return;
  }
  if (page === "directory") {
    const listScroll = pendingListScroll != null ? pendingListScroll : (preserveListScroll ? (document.querySelector("#person-list")?.scrollTop ?? 0) : 0);
    const windowScroll = pendingWindowScroll;
    pendingListScroll = null;
    pendingWindowScroll = null;
    const directoryDraft = readDirectoryDraft();
    app.innerHTML = directoryView();
    restoreDirectoryDraft(directoryDraft);
    const list = document.querySelector("#person-list");
    if (list) list.scrollTop = listScroll;
    if (windowScroll != null) requestAnimationFrame(() => window.scrollTo(0, windowScroll));
    return;
  }
  if (page !== "youth" && !eldersPeople().length && view === "people") {
    app.innerHTML = `${tabs()}${rosterNeeded()}`;
    return;
  }
  const listScroll = pendingListScroll != null ? pendingListScroll : (preserveListScroll ? (document.querySelector("#person-list")?.scrollTop ?? 0) : 0);
  const windowScroll = pendingWindowScroll;
  pendingListScroll = null;
  pendingWindowScroll = null;
  app.innerHTML = `${tabs()}${summary()}${view === "people" ? peopleView() : view === "month" ? monthView() : importView()}`;
  try {
    restoreContactDraft(contactDraft);
  } finally {
    restoreCommentDraft(commentDraft);
  }
  const list = document.querySelector("#person-list");
  if (list) {
    list.scrollTop = listScroll;
    requestAnimationFrame(() => {
      const current = document.querySelector("#person-list");
      if (current) current.scrollTop = listScroll;
    });
  }
  if (windowScroll != null) requestAnimationFrame(() => window.scrollTo(0, windowScroll));
  if (focusReachOutDate) {
    focusReachOutDate = false;
    document.querySelector('form[data-form="plan"] input[name="date"]')?.focus();
  }
}

function renderPageChrome() {
  document.body.dataset.page = page;
  document.querySelectorAll("[data-page-header]").forEach((block) => {
    block.hidden = false;
  });
  document.querySelectorAll("[data-page-link]").forEach((button) => {
    button.setAttribute("aria-pressed", button.dataset.pageLink === page ? "true" : "false");
  });
  presidencyHost?.setAttribute("aria-label", page === "youth" ? "Youth quorums" : "EQ Presidency");
  syncFreeze();
}

function setFreezeOpen(open) {
  const panel = document.querySelector("#freeze-panel");
  const opener = document.querySelector("#open-freeze");
  if (panel) panel.hidden = !open;
  if (opener) opener.setAttribute("aria-expanded", open ? "true" : "false");
}

function syncFreeze() {
  const signedIn = Boolean(state);
  const frozen = state?.frozen === true;
  const access = state?.freeze || {};
  document.body.classList.toggle("is-frozen", frozen);
  const banner = document.querySelector("#freeze-banner");
  if (banner) banner.hidden = !frozen;
  const opener = document.querySelector("#open-freeze");
  const panel = document.querySelector("#freeze-panel");
  if (!signedIn && panel) panel.hidden = true;
  if (opener) opener.setAttribute("aria-expanded", panel && !panel.hidden ? "true" : "false");
  const toggle = document.querySelector("#freeze-toggle");
  if (toggle) {
    const turnOff = access.canDisable === true && frozen;
    const turnOn = access.canEnable === true && !frozen;
    toggle.hidden = false;
    toggle.disabled = !(turnOn || turnOff);
    toggle.textContent = turnOff ? "Turn freeze off" : "Freeze";
    toggle.dataset.on = turnOff ? "false" : "true";
  }
}

function isYouthMember(person) {
  return person?.group === "priests" || person?.group === "teachers";
}

function isYouthVisit(person) {
  return person?.list === "youth";
}

function eldersPeople() {
  return (state?.people || []).filter((person) => !isYouthMember(person) && !isYouthVisit(person));
}

function matchingMinisteringBrothers() {
  const needle = search.trim();
  if (!needle) return [];
  return eldersPeople().filter((person) => personSearchHit(person, needle));
}

function ministeringBrotherSearchMarkup(people = matchingMinisteringBrothers()) {
  if (!people.length) return "";
  return `<section class="youth-list-block"><h3>Ministering brothers</h3>${people.map((person) => `<div class="person ${state.rosterMode ? person.rosterStatusKey : person.outreachStatus}${hasCompanionPair(nameKey(person)) ? " has-companion" : ""}" data-action="select-person" data-id="${esc(person.id)}" aria-current="${person.id === selectedPersonId}">
      <strong>${esc(personLabel(person))}</strong>
      <small>${esc(person.priesthood || "Brother")}</small>
    </div>`).join("")}</section>`;
}

function ministeringBrotherOptions(selected) {
  const names = [];
  const add = (name) => {
    const text = String(name || "").trim();
    if (!text || names.some((item) => directoryNameMatches(item, text))) return;
    names.push(text);
  };
  for (const person of eldersPeople()) add(nameKey(person));
  add(selected);
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  return [`<option value="">—</option>`, ...names.map((name) => `<option value="${esc(name)}" ${directoryNameMatches(name, selected) ? "selected" : ""}>${esc(name)}</option>`)].join("");
}

function youthMembers(group = "all") {
  return (state?.people || []).filter((person) => isYouthMember(person) && (group === "all" || person.group === group));
}

function youthVisits() {
  return (state?.people || []).filter((person) => isYouthVisit(person));
}

function pagePeople() {
  return page === "youth" ? youthVisits() : eldersPeople();
}

function renderPresidency() {
  if (!presidencyHost) return;
  const active = document.activeElement;
  if (active && presidencyHost.contains(active) && active.matches("input, textarea, select")) return;
  if (page === "youth") {
    presidencyHost.innerHTML = renderYouthRosters();
    return;
  }
  const members = state?.presidency || [];
  if (!members.length) {
    presidencyHost.innerHTML = "";
    return;
  }
  presidencyHost.innerHTML = `<form class="presidency-board">
    <p class="eyebrow">EQ Presidency</p>
    <span class="pres-head">Name</span>
    <span class="pres-head">Phone</span>
    <span class="pres-head">Email</span>
    <span class="pres-head">Position</span>
    ${members.map((member, index) => `<span class="pres-name-line"><input id="pres-name-${index}" class="pres-name${index === 0 ? " is-president" : ""}" name="name-${index}" value="${esc(member.name)}" required autocomplete="off" aria-label="${esc(member.role)} name">${assignedCountButton(member.name, eldersPeople())}${memberCommentButton(member.name)}</span>
      <input name="phone-${index}" type="tel" inputmode="tel" autocomplete="off" value="${esc(formatPhone(member.phone || ""))}" aria-label="${esc(member.role)} phone" placeholder="Phone">
      <input name="email-${index}" type="email" inputmode="email" autocomplete="off" value="${esc(member.email || "")}" aria-label="${esc(member.role)} email" placeholder="Email">
      <p class="position${index === 0 ? " is-president" : ""}">${esc(member.role)}</p>`).join("")}
  </form>`;
}

function renderCalendar() {
  const host = document.querySelector("#month-calendar");
  if (!host) return;
  const now = new Date();
  const year = calendarMonth.getFullYear();
  const monthIndex = calendarMonth.getMonth();
  const monthKey = `${year}-${String(monthIndex + 1).padStart(2, "0")}`;
  const title = calendarMonth.toLocaleDateString("en-US", { month: "long", year: "numeric" });
  const firstWeekday = new Date(year, monthIndex, 1).getDay();
  const daysInMonth = new Date(year, monthIndex + 1, 0).getDate();
  const viewingNow = year === now.getFullYear() && monthIndex === now.getMonth();
  const marks = state?.calendarMarks || {};
  const weekdays = ["S", "M", "T", "W", "T", "F", "S"];
  const cells = weekdays.map((label) => `<span class="cal-dow">${label}</span>`);
  for (let index = 0; index < firstWeekday; index += 1) cells.push(`<span class="cal-day is-empty"></span>`);
  for (let day = 1; day <= daysInMonth; day += 1) {
    const iso = `${monthKey}-${String(day).padStart(2, "0")}`;
    const mark = marks[iso] || {};
    const notices = state?.notifyMarks?.[iso] || [];
    const kinds = [...(mark.kinds || [])];
    if (notices.length && !kinds.includes("notify")) kinds.push("notify");
    const people = mark.people || [];
    const dots = kinds.map((kind) => {
      const label = kind === "scheduled" ? "Scheduled" : kind === "reschedule" ? "Re-Schedule" : kind === "driveby" ? "Drive by" : kind === "with_youth" ? "With youth" : kind === "temporary" ? "Temporary visit" : kind === "outing" ? "Temporary outing" : kind === "consistent" ? "Consistent visit" : kind === "notify" ? "Notify families" : "Reach out";
      return `<span class="cal-dot ${kind}" title="${label}"></span>`;
    }).join("");
    const described = [`${title} ${day}`];
    if (kinds.includes("scheduled")) described.push("scheduled");
    if (kinds.includes("reschedule")) described.push("re-schedule");
    if (kinds.includes("reach_out")) described.push("reach out");
    if (kinds.includes("driveby")) described.push("drive by");
    if (kinds.includes("with_youth")) described.push("with youth");
    if (kinds.includes("temporary")) described.push("temporary visit");
    if (kinds.includes("outing")) described.push("temporary outing");
    if (kinds.includes("consistent")) described.push("consistent visit");
    if (kinds.includes("notify")) described.push("notify families");
    const today = viewingNow && day === now.getDate() ? " is-today" : "";
    const open = dayFilter === iso ? " is-open" : "";
    const inner = `<span class="cal-marks">${dots}</span><span class="cal-num">${day}</span>`;
    if (people.length || kinds.includes("with_youth") || kinds.includes("temporary") || kinds.includes("outing") || kinds.includes("notify")) {
      described.push("show the brothers for this day");
      cells.push(`<button type="button" class="cal-day${today}${open}" data-action="open-day" data-date="${iso}" data-marks="${esc(kinds.join(" "))}" aria-pressed="${dayFilter === iso}" aria-label="${esc(described.join(", "))}">${inner}</button>`);
    } else {
      cells.push(`<span class="cal-day${today}${open}" data-date="${iso}" data-marks="${esc(kinds.join(" "))}" aria-label="${esc(described.join(", "))}">${inner}</span>`);
    }
  }
  host.innerHTML = `<div class="cal-nav">
      <button type="button" class="cal-shift" data-action="shift-month" data-delta="-1" aria-label="Previous month">‹</button>
      <p class="cal-title">${esc(title)}</p>
      <button type="button" class="cal-shift" data-action="shift-month" data-delta="1" aria-label="Next month">›</button>
    </div>
    <div class="cal-grid">${cells.join("")}</div>`;
}

const YOUTH_SECTIONS = [
  ["priests-presidency", "priests", "presidency", "Priests Quorum"],
  ["priests-adults", "priests", "adults", "Priests Quorum Adult Leaders"],
  ["teachers-presidency", "teachers", "presidency", "Teachers Quorum"],
  ["teachers-adults", "teachers", "adults", "Teachers Quorum Adult Leaders"],
];

const YOUTH_LISTS = [
  ["priests-quorum", "Priests Quorum", "priests"],
  ["teachers-quorum", "Teachers Quorum", "teachers"],
  ["leaders", "Leaders", ""],
];

const openYouthSections = new Set();
let openYouthContact = "";

function renderYouthRosters() {
  const leadership = state?.youthLeadership || { priests: [], teachers: [] };
  return `<div class="youth-boards">${YOUTH_SECTIONS.map(([id, quorum, section, label]) => {
    const open = openYouthSections.has(id);
    const rows = (leadership[quorum] || []).map((row, index) => ({ row, index })).filter((item) => item.row.section === section);
    const members = section === "presidency" ? quorumMembers(quorum, leadership[quorum] || []) : [];
    return `<section class="youth-section">
      <button type="button" class="roster-title" data-action="toggle-youth-section" data-section="${id}" aria-expanded="${open}">${esc(label)}</button>
      ${open ? youthSectionBoard(quorum, label, rows, members) : ""}
    </section>`;
  }).join("")}</div>`;
}

function quorumMembers(quorum, leaders) {
  const used = new Set(leaders.map((row) => String(row.name || "").trim().toLowerCase()).filter(Boolean));
  return youthMembers(quorum).filter((person) => !used.has(nameKey(person).trim().toLowerCase()));
}

function youthContactRow(key, nameCell, position, phoneName, phoneValue, phoneLabel, emailName, emailValue, emailLabel) {
  const open = openYouthContact === key ? " is-open" : "";
  return `<div class="pres-person${open}" data-contact="${esc(key)}">
    ${nameCell}
    <p class="${position.className}">${esc(position.text)}</p>
    <input name="${esc(phoneName)}" type="tel" inputmode="tel" autocomplete="off" value="${esc(formatPhone(phoneValue || ""))}" aria-label="${esc(phoneLabel)}" placeholder="Phone">
    <input name="${esc(emailName)}" type="email" inputmode="email" autocomplete="off" value="${esc(emailValue || "")}" aria-label="${esc(emailLabel)}" placeholder="Email">
  </div>`;
}

function youthSectionBoard(quorum, label, rows, members) {
  const visits = youthVisits();
  const leaderRows = rows.map(({ row, index }) => {
    const president = index === 0 ? " is-president" : "";
    const known = youthKnownContact(row.name);
    const nameCell = `<span class="pres-name-line"><input class="pres-name${president}" name="name-${quorum}-${index}" value="${esc(row.name || "")}" autocomplete="off" aria-label="${esc(label)} ${esc(row.role)} name">${assignedCountButton(row.name, visits, quorum)}${memberCommentButton(row.name, "youth")}</span>`;
    return youthContactRow(
      `${quorum}:${index}`,
      nameCell,
      { className: `position${president}`, text: row.role },
      `phone-${quorum}-${index}`,
      row.phone || known.phone,
      `${row.role} phone`,
      `email-${quorum}-${index}`,
      row.email || known.email,
      `${row.role} email`,
    );
  }).join("");
  const memberLabel = members.length ? `<span class="pres-section">Members</span>` : "";
  const memberRows = members.map((person) => {
    const name = nameKey(person);
    const known = youthKnownContact(name);
    const nameCell = `<span class="pres-name-line"><input class="pres-name" name="name-member-${esc(person.id)}" value="${esc(name)}" autocomplete="off" aria-label="${esc(name)} name">${assignedCountButton(name, visits, quorum)}${memberCommentButton(name, "youth")}</span>`;
    return youthContactRow(
      `member:${person.id}`,
      nameCell,
      { className: "position", text: person.priesthood || "" },
      `phone-member-${person.id}`,
      person.phone || known.phone,
      `${name} phone`,
      `email-member-${person.id}`,
      person.email || known.email,
      `${name} email`,
    );
  }).join("");
  return `<form class="presidency-board quorum-${quorum}" data-quorum="${quorum}">
    <span class="pres-head">Name</span>
    <span class="pres-head">Position</span>
    ${leaderRows}
    ${memberLabel}
    ${memberRows}
  </form>`;
}

function openCalendarDay(iso) {
  const volunteers = youthHelpForDay(iso);
  const fromDirectory = page === "directory";
  const temporary = temporaryVisitsOn(iso);
  const outings = leaderOutingsOn(iso);
  const notices = noticesOn(iso);
  if (volunteers.length) page = "youth";
  else if (fromDirectory) page = "elders";
  const people = peopleForDay(iso);
  if (!people.length && !volunteers.length && !temporary.length && !outings.length && !notices.length) {
    if (fromDirectory) page = "directory";
    return;
  }
  if (volunteers.length) youthList = "visits";
  inbox = "";
  viewAll = false;
  assigneeFilter = "";
  dayFilter = iso;
  archiveOpen = people.length > 0 && people.every((person) => personIsArchived(person));
  archiveChoicesFor = "";
  statusFilter = "all";
  officeFilter = "all";
  search = "";
  view = "people";
  detailForm = null;
  cardSolo = false;
  selectedPersonId = people[0]?.id || null;
  render();
  const current = document.querySelector("#person-list .person[aria-current='true']");
  const list = document.querySelector("#person-list");
  if (current && list) {
    const top = current.offsetTop - list.offsetTop;
    const bottom = top + current.offsetHeight;
    if (top < list.scrollTop) list.scrollTop = top;
    else if (bottom > list.scrollTop + list.clientHeight) list.scrollTop = bottom - list.clientHeight;
  }
}

function peopleForDay(iso) {
  const mark = state?.calendarMarks?.[iso] || {};
  const ids = new Set(mark.people || []);
  const prefer = new Set(mark.kinds || []);
  const source = page === "youth" ? [...youthMembers(), ...youthVisits()] : pagePeople();
  return source
    .filter((person) => ids.has(person.id))
    .slice()
    .sort((a, b) => {
      const rank = (person) => (prefer.has(person.rosterStatusKey) ? 0 : 1);
      return rank(a) - rank(b) || nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" });
    });
}

function commentsView() {
  const youth = inbox === "youth";
  const messages = inboxMessages();
  const members = youth ? [] : (state.presidency || []).filter((member) => member.name);
  const visible = commentFor ? messages.filter((message) => (message.mentions || []).includes(commentFor)) : messages;
  const nameButton = (name, count) => {
    const pressed = commentFor === name;
    return `<button type="button" data-action="comment-for" data-name="${esc(name)}" aria-pressed="${pressed}">${esc(name || "All")} ${count}</button>`;
  };
  return `<section class="comment-list" aria-label="${youth ? "Youth comments" : "Comments"}">
    <div class="comment-filters" role="group" aria-label="Whose comments">
      ${nameButton("", messages.length)}
      ${members.map((member) => nameButton(member.name, messages.filter((message) => (message.mentions || []).includes(member.name)).length)).join("")}
    </div>
    ${visible.map((message) => `<article class="comment" id="comment-${esc(message.id)}">
      ${message.personName ? `<button type="button" class="comment-who" data-action="open-comment-person" data-id="${esc(message.personId)}" data-comment="${esc(message.id)}">${esc(message.personName)}</button>` : ""}
      <div class="comment-text">${mentionHtml(message.body)}</div>
      <p class="needs-answer">Needs an answer</p>
      ${answerTools(message.id)}
    </article>`).join("")}
    ${commentFor && !visible.length ? `<p class="empty">No comments for ${esc(commentFor)}.</p>` : ""}
  </section>`;
}

function mentionChoices() {
  if (page !== "youth") return (state?.presidency || []).filter((member) => member.name);
  const people = [];
  const add = (name, role) => {
    const text = String(name || "").trim();
    if (!text || people.some((item) => item.name.toLowerCase() === text.toLowerCase())) return;
    people.push({ name: text, role: role || "" });
  };
  for (const quorum of ["priests", "teachers"]) {
    for (const row of state?.youthLeadership?.[quorum] || []) add(row.name, row.role);
    for (const person of youthMembers(quorum)) add(nameKey(person), person.priesthood || "");
  }
  return people;
}

function commentsForMember(name, which = "elders") {
  if (!name) return [];
  const messages = which === "youth" ? state?.youthOpenMessages : state?.openMessages;
  return (messages || []).filter((message) => (message.mentions || []).includes(name));
}

function showMemberComments(name, which = "elders") {
  if (!commentsForMember(name, which).length) return;
  if (inbox === which && commentFor === name) {
    inbox = "";
    commentFor = "";
  } else {
    inbox = which;
    commentFor = name;
  }
  render();
}

function commentCountIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4 5h16a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H9l-4 3v-3H4a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function memberCommentButton(name, which = "elders") {
  const count = commentsForMember(name, which).length;
  if (!count) return "";
  const pressed = inbox === which && commentFor === name;
  const label = `${count} ${count === 1 ? "comment" : "comments"} for ${name}`;
  return `<button type="button" class="comment-count" data-action="show-comments" data-which="${esc(which)}" data-name="${esc(name)}" aria-pressed="${pressed}" aria-label="${esc(label)}">${commentCountIcon()}${count}</button>`;
}

function rosterNeeded() {
  return `<section class="card stack">
    <h2>The quorum list is not here yet</h2>
    <p>The outreach Google Sheet is still private, so this page has no names, no contact history, and no phone numbers or email addresses. Nothing was filled in as a sample.</p>
    <p>What is needed from that sheet is one CSV export: File, Download, Comma-separated values. Import it and the people list, outreach status, and open visit slots can be used.</p>
    <div class="actions">
      <button type="button" class="primary" data-action="view" data-view="import">Import a CSV</button>
    </div>
  </section>`;
}

function renderPeopleList() {
  const list = document.querySelector("#person-list");
  if (!list) return;
  const reminding = page !== "youth" && notifyList && !dayFilter;
  if (reminding) {
    list.innerHTML = notifyListMarkup();
    const reminderCount = document.querySelector("#people-card .muted");
    if (reminderCount) {
      const total = visibleReminders().length;
      reminderCount.textContent = `${total} ${total === 1 ? "family to notify" : "families to notify"}`;
    }
    return;
  }
  const scheduled = showingScheduled();
  const assignments = showingAssignments();
  const youthLists = showingYouthLists();
  const brothers = page === "youth" && !scheduled ? ministeringBrotherSearchMarkup() : "";
  list.innerHTML = `${scheduled ? scheduledListMarkup() : youthLists ? youthListMarkup() : assignments ? assignmentListMarkup() : personButtons()}${brothers}`;
  const count = document.querySelector("#people-card .muted");
  if (count && (scheduled || youthLists || assignments)) {
    const extra = page === "youth" && !scheduled ? matchingMinisteringBrothers().length : 0;
    const total = (scheduled ? scheduledRows().length : assignments ? visibleAssignments().length : youthVisibleEntries().length) + extra;
    const noun = scheduled ? (total === 1 ? "appointment" : "appointments") : assignments ? (total === 1 ? "assignment" : "assignments") : (total === 1 ? "person" : "people");
    count.textContent = `${total} ${noun}`;
  }
}

function monthValue() {
  return monthInput?.value || currentMonth();
}

function privateOn() {
  return true;
}

function savedAuthor() {
  return (authorInput?.value || localStorage.getItem("mvp-author") || "").trim();
}

function tabs() {
  if (state?.rosterMode) return "";
  return `<nav class="tabs" aria-label="Portal sections">
    ${tab("people", "People")}
    ${tab("month", "Month schedule")}
    ${tab("import", "Import")}
  </nav>`;
}

function tab(id, label) {
  return `<button type="button" data-action="view" data-view="${id}" aria-selected="${view === id}">${label}</button>`;
}

function summary() {
  if (state.rosterMode) return rosterSummary();
  const counts = countStatuses();
  const open = state.slots.filter((slot) => slot.status === "open").length;
  const taken = state.slots.length - open;
  return `<div class="summary" aria-label="Outreach summary">
    ${filterButton("all", state.people.length, "Everyone")}
    ${filterButton("not_contacted", counts.not_contacted)}
    ${filterButton("awaiting_reply", counts.awaiting_reply)}
    ${filterButton("replied", counts.replied)}
    ${filterButton("scheduled", counts.scheduled)}
    ${filterButton("completed", counts.completed)}
    ${filterButton("declined", counts.declined)}
    <span class="pill open">${open} open</span>
    <span class="pill taken">${taken} taken</span>
  </div>`;
}

function personIsArchived(person) {
  return ARCHIVE_STATUS_ORDER.includes(person?.rosterStatusKey || "") || Boolean(person?.onMission);
}

function applyMission(personId, force) {
  const person = (state?.people || []).find((item) => item.id === personId);
  const currently = Boolean(person?.onMission || person?.rosterStatusKey === "mission");
  const on = force === true ? true : force === false ? false : !currently;
  viewAll = false;
  assigneeFilter = "";
  dayFilter = "";
  search = "";
  officeFilter = "all";
  if (on) {
    archiveOpen = true;
    statusFilter = "mission";
  }
  const status = on ? "Mission" : (person?.rosterStatusKey === "mission" ? "" : (person?.rosterStatus || ""));
  archiveChoicesFor = "";
  post(`/api/people/${personId}/status`, { status, mission: on }).then((next) => {
    state = next;
    selectedPersonId = personId;
    render();
  }).catch(showError);
}

function applyStatus(personId, status, options = {}) {
  if (status === "Reach Out") focusReachOutDate = true;
  if (!options.keepView) {
    const archiveKey = {
      Moved: "moved",
      Mission: "mission",
      "Do Not Contact": "do_not_contact",
      "Not Interested": "not_interested",
      "No Contact Info": "no_contact_info",
      "No Response": "no_response",
      Declined: "declined",
      Visited: "visited",
    }[status];
    if (archiveKey) {
      viewAll = false;
      assigneeFilter = "";
      archiveOpen = true;
      statusFilter = archiveKey;
      dayFilter = "";
      search = "";
      officeFilter = "all";
    } else {
      const activeKey = {
        "Reach Out": "reach_out",
        "Re-Schedule": "reschedule",
        Scheduled: "scheduled",
        "Drive by": "driveby",
      }[status] || "none";
      viewAll = false;
      assigneeFilter = "";
      if (archiveOpen) archiveOpen = false;
      if (statusFilter !== "all" && statusFilter !== activeKey) statusFilter = "all";
    }
  }
  archiveChoicesFor = "";
  post(`/api/people/${personId}/status`, { status, visitedOn: clientToday() }).then((next) => {
    state = next;
    selectedPersonId = personId;
    const person = selectedPerson();
    if (options.keepView && (!person || !personMatchesFilters(person))) selectedPersonId = null;
    render();
  }).catch(showError);
}

function rosterSummary() {
  if (page === "youth") return youthRosterSummary();
  const source = eldersPeople();
  const cohort = source.filter((person) => personIsArchived(person) === archiveOpen);
  const counts = {};
  for (const person of cohort) {
    const key = person.rosterStatusKey || "none";
    counts[key] = (counts[key] || 0) + 1;
  }
  if (archiveOpen) counts.mission = cohort.filter((person) => person.onMission || person.rosterStatusKey === "mission").length;
  const archivedCount = source.filter((person) => personIsArchived(person)).length;
  const activeCount = source.length - archivedCount;
  const offices = [...new Set(cohort.map((person) => person.priesthood).filter(Boolean))].sort((a, b) => a.localeCompare(b));
  const archiveButton = `<button type="button" class="archive-toggle" data-action="archive" aria-pressed="${!notifyList && !viewAll && archiveOpen}">Archive <span class="pill-count">${archivedCount}</span></button>`;
  const visitButton = filterButton("all", activeCount, "To Visit");
  const statusButton = (key) => filterButton(key, counts[key] || 0, STATUS_LABELS[key] || key);
  const beforeVisit = ["scheduled", "driveby", "reschedule"].map(statusButton).join("");
  const afterVisit = ["reach_out", "none"].map(statusButton).join("");
  const archiveButtons = ARCHIVE_STATUS_ORDER.map(statusButton).join("");
  const allButton = `<button type="button" data-action="view-all" aria-pressed="${viewAll}">All <span class="pill-count">${source.length}</span></button>`;
  const notifyButton = `<button type="button" data-action="show-notify" aria-pressed="${notifyList}">Notify <span class="pill-count">${pendingReminders().length}</span></button>`;
  const bubbles = archiveOpen
    ? `${notifyButton}${archiveButtons}${allButton}${archiveButton}`
    : `${notifyButton}${beforeVisit}${visitButton}${afterVisit}${allButton}${archiveButton}`;
  return `<div class="summary visit-pills" aria-label="Brother filters">
    ${bubbles}
    <label class="inline-filter">Priesthood
      <select data-action="office" aria-label="Filter by priesthood">
        <option value="all" ${officeFilter === "all" ? "selected" : ""}>All offices</option>
        ${offices.map((office) => `<option value="${esc(office)}" ${officeFilter === office ? "selected" : ""}>${esc(office)}</option>`).join("")}
      </select>
    </label>
  </div>`;
}

function filterButton(status, count, label = STATUS_LABELS[status]) {
  const pressed = !notifyList && !viewAll && !dayFilter && statusFilter === status && (status === "all" ? !archiveOpen : true);
  return `<button type="button" data-action="filter" data-status="${status}" aria-pressed="${pressed}">${esc(label)} <span class="pill-count">${count}</span></button>`;
}

function countStatuses() {
  const counts = { not_contacted: 0, awaiting_reply: 0, replied: 0, scheduled: 0, completed: 0, declined: 0 };
  for (const person of state.people) counts[person.outreachStatus] += 1;
  return counts;
}

function listTitle() {
  if (assigneeFilter) return assigneeFilter;
  if (viewAll) return "All";
  if (dayFilter) return formatDate(dayFilter);
  if (archiveOpen && statusFilter === "all") return "Archive";
  if (statusFilter !== "all") return STATUS_LABELS[statusFilter];
  return "To Visit";
}

function clearYouthFocus() {
  selectedPersonId = null;
  selectedCompanionName = "";
  directoryFocus = null;
  directoryAdding = false;
  cardSolo = false;
  cardTrail = [];
}

function youthOpenCard() {
  if (page !== "youth" || dayFilter) return "";
  if (youthList === "companions" && selectedCompanionName) return "companion";
  if (youthList === "scheduled" && directoryFocus?.directoryId) return "directory";
  if (selectedPersonId) return "person";
  return "";
}

function peopleView() {
  const youthOpen = youthOpenCard();
  if (youthOpen) {
    const id = youthOpen === "companion" ? "companion-detail" : "person-detail";
    const body = youthOpen === "companion" ? companionDetail() : youthOpen === "directory" ? directoryDetail() : personDetail();
    return `<section class="layout layout-single"><div class="card" id="${id}">${body}</div></section>`;
  }
  if (cardSolo && selectedPersonId && page !== "youth") {
    return `<section class="layout layout-single"><div class="card" id="person-detail">${personDetail()}</div></section>`;
  }
  const reminding = page !== "youth" && notifyList && !dayFilter;
  const scheduled = !reminding && showingScheduled();
  const youthLists = !reminding && showingYouthLists();
  const assignments = !reminding && showingAssignments();
  const people = reminding || scheduled || youthLists || assignments ? [] : filteredPeople();
  const brotherMatches = page === "youth" && !reminding && !scheduled ? matchingMinisteringBrothers() : [];
  const title = reminding ? "Notify" : scheduled ? (archiveOpen ? "Archive" : "Scheduled") : assignments ? "Assignments" : youthLists ? youthListTitle() : listTitle();
  const helpCount = !reminding && page === "youth" && dayFilter ? youthHelpForDay(dayFilter).length : 0;
  const dayCount = !reminding && !scheduled && !youthLists && !assignments && dayFilter ? temporaryVisitsOn(dayFilter).length + leaderOutingsOn(dayFilter).length : 0;
  const noticeCount = !reminding && !scheduled && !youthLists && !assignments && dayFilter ? noticesOn(dayFilter).length : 0;
  const reminderCount = reminding ? visibleReminders().length : 0;
  const total = reminderCount + (scheduled ? scheduledRows().length : assignments ? visibleAssignments().length : youthLists ? youthVisibleEntries().length : people.length) + brotherMatches.length + helpCount + dayCount + noticeCount;
  const companionOpen = page === "youth" && youthList === "companions" && Boolean(selectedCompanionName);
  const showDetail = !reminding && !scheduled && (companionOpen || !state.rosterMode || Boolean(selectedPersonId));
  const onlyDayVisits = !reminding && !scheduled && !youthLists && !assignments && people.length === 0 && dayCount > 0 && noticeCount === 0;
  const onlyNotices = !reminding && !scheduled && !youthLists && !assignments && people.length === 0 && dayCount === 0 && noticeCount > 0;
  const noun = reminding || onlyNotices
    ? (total === 1 ? "family to notify" : "families to notify")
    : onlyDayVisits || scheduled
    ? (total === 1 ? "appointment" : "appointments")
    : assignments
    ? (total === 1 ? "assignment" : "assignments")
    : page === "youth" ? (total === 1 ? "person" : "people") : (total === 1 ? "brother" : "brothers");
  const markup = `${reminding ? notifyListMarkup() : scheduled ? scheduledListMarkup() : youthLists ? youthListMarkup() : assignments ? assignmentListMarkup() : personButtons(people)}${ministeringBrotherSearchMarkup(brotherMatches)}`;
  return `<section class="layout${showDetail ? "" : " layout-single"}">
    <div class="card" id="people-card">
      <div class="row">
        <h2>${esc(title)}</h2>
        ${youthGroupTextControl()}
        ${elderGroupTextControl()}
      </div>
      <p class="muted">${total} ${state.rosterMode ? noun : "in this list"}</p>
      <input id="search" class="search" type="search" placeholder="Search by name" value="${esc(search)}" aria-label="Search by name">
      <div id="person-list" class="person-list">${markup}</div>
    </div>
    ${showDetail ? `<div class="card" id="${companionOpen ? "companion-detail" : "person-detail"}">${companionOpen ? companionDetail() : personDetail()}</div>` : ""}
  </section>`;
}

function showingAssignments() {
  return page === "youth" && youthList === "assignments" && !archiveOpen && !assigneeFilter && !dayFilter;
}

function showingYouthLists() {
  return page === "youth" && youthList !== "visits" && youthList !== "assignments" && youthList !== "temporary" && youthList !== "scheduled" && !archiveOpen && !assigneeFilter && !dayFilter;
}

function showingScheduled() {
  return page === "youth" && youthList === "scheduled" && !dayFilter && !assigneeFilter;
}

function viewedMonth() {
  return `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
}

function scheduledRows() {
  const month = viewedMonth();
  const needle = search.trim().toLowerCase();
  return (state?.temporaryVisits || [])
    .filter((row) => row.familyName && row.meetingDate)
    .filter((row) => (archiveOpen ? row.done || row.month < month : row.month === month && !row.done))
    .filter((row) => !needle || `${row.adultName} ${row.youthName} ${row.familyName}`.toLowerCase().includes(needle))
    .sort((a, b) => String(a.meetingDate).localeCompare(String(b.meetingDate)) || String(a.meeting).localeCompare(String(b.meeting)) || String(a.familyName).localeCompare(String(b.familyName), "en", { sensitivity: "base" }));
}

function scheduledGroups() {
  const groups = [];
  for (const row of scheduledRows()) {
    const key = `${row.adultDirectoryId}|${row.adultMember}|${String(row.youthName || "").trim().toLowerCase()}`;
    let group = groups.find((item) => item.key === key);
    if (!group) {
      group = { key, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups;
}

function scheduledCount() {
  const month = viewedMonth();
  return (state?.temporaryVisits || []).filter((row) => row.month === month && !row.done && row.meetingDate && row.familyName).length;
}

function scheduledArchiveCount() {
  const month = viewedMonth();
  return (state?.temporaryVisits || []).filter((row) => row.familyName && row.meetingDate && (row.done || row.month < month)).length;
}

function temporaryVisitsOn(iso) {
  return (state?.temporaryVisits || []).filter((row) => !row.done && row.familyName && row.meetingDate === iso);
}

function noticesOn(iso) {
  return state?.notifyMarks?.[iso] || [];
}

function pendingReminders() {
  const seen = new Set();
  const rows = [];
  for (const list of Object.values(state?.notifyMarks || {})) {
    for (const row of list || []) {
      if (row.notified) continue;
      const key = `${row.kind}|${row.id}`;
      if (seen.has(key)) continue;
      seen.add(key);
      rows.push(row);
    }
  }
  return rows.sort((a, b) => String(a.visitDate).localeCompare(String(b.visitDate)) || String(a.family).localeCompare(String(b.family), "en", { sensitivity: "base" }));
}

function visibleReminders() {
  const needle = search.trim().toLowerCase();
  return pendingReminders().filter((row) => !needle || `${row.family} ${row.who} ${row.adultName || ""} ${row.companion || ""} ${row.visitLabel || ""}`.toLowerCase().includes(needle));
}

function notifyDayMarkup(iso) {
  const rows = noticesOn(iso).filter((row) => !row.notified);
  if (!rows.length) return "";
  return `<section class="notify-day">${rows.map((row) => notifyCard(row)).join("")}</section>`;
}

function notifyListMarkup() {
  const rows = visibleReminders();
  if (!rows.length) return `<p class="empty">${search.trim() ? "No families match this search." : "No families to notify."}</p>`;
  return `<section class="notify-day">${rows.map((row) => notifyCard(row)).join("")}</section>`;
}

function noticeBrother(row) {
  if (!row) return null;
  if (row.kind === "temporary") return personByName(row.adultName) || personByName(String(row.who || "").split(" · ")[0]);
  if (row.kind === "visit") {
    const visit = (state?.visits || []).find((item) => item.id === row.id);
    return (state?.people || []).find((item) => item.id === visit?.personId) || null;
  }
  const person = (state?.people || []).find((item) => item.id === row.id);
  if (row.kind === "youth-visit" && person?.assigned?.length) {
    const adult = personByName(person.assigned[0]);
    if (adult) return adult;
  }
  return person || null;
}

function notifyCard(row) {
  const brother = noticeBrother(row);
  const adultName = row.kind === "temporary" ? (row.adultName || nameKey(brother) || "") : (nameKey(brother) || row.family || "");
  const youth = row.kind === "temporary" || row.kind === "youth-visit";
  const companion = row.kind === "temporary" ? (row.companion || "") : directoryCompanionNames(adultName).join(" and ");
  const script = reminderMessage({
    name: brotherGivenName(adultName),
    kind: youth ? "Youth Ministry" : "Ministering Visit",
    when: row.visitLabel || "",
    household: row.kind === "temporary" ? row.family : directoryHouseholdFor(adultName),
    individual: row.kind === "temporary" ? "" : adultName,
    companion,
  });
  const phone = String(brother?.phone || "").trim();
  const email = String(brother?.email || "").trim();
  const textHref = phone ? `sms:${phone}?&body=${encodeURIComponent(script)}` : "";
  const line = [row.who, row.visitLabel].filter(Boolean).join(" · ");
  const openName = adultName || row.family || "";
  return `<article class="notify-row">
    <button type="button" class="notify-copy" data-action="open-notice" data-person="${esc(brother?.id || "")}" data-name="${esc(openName)}">
      <strong>${esc(row.family)}</strong>
      ${line ? `<small>${esc(line)}</small>` : ""}
    </button>
    <span class="notify-actions">
      <a class="tiny" data-reminder="email" target="_blank" rel="noopener" href="${esc(gmailHref(email, script))}">Email</a>
      <a class="tiny" data-reminder="call" href="${phone ? esc(`tel:${phone}`) : "#"}">Call</a>
      <a class="tiny" data-reminder="text" href="${textHref ? esc(textHref) : "#"}">Text</a>
    </span>
    <button type="button" class="mark-visited" data-action="confirm-notified" data-kind="${esc(row.kind)}" data-id="${esc(row.id)}" aria-label="Record that he was notified">✓</button>
  </article>`;
}

function brotherGivenName(full) {
  const raw = String(full || "").trim();
  const comma = raw.indexOf(",");
  const rest = comma === -1 ? raw : raw.slice(comma + 1).trim();
  return rest.split(/\s+/).filter(Boolean)[0] || raw;
}

function directoryHouseholdFor(fullName) {
  for (const row of state?.directory || []) {
    for (const member of row.members || []) {
      if (directoryNameMatches(directoryPersonName(row, member), fullName)) return row.name || "";
    }
  }
  return "";
}

function personByName(name) {
  const matches = (state?.people || []).filter((person) => directoryNameMatches(nameKey(person), name) || directoryNameMatches(person.displayName, name));
  return matches.find((person) => !isYouthMember(person) && !isYouthVisit(person)) || matches[0] || null;
}

function gmailHref(email, script) {
  const params = new URLSearchParams({
    view: "cm",
    fs: "1",
    to: email || "",
    su: "Scheduled visit reminder",
    body: script,
  });
  return `https://mail.google.com/mail/?${params.toString()}`;
}

function visitConflicts(row) {
  if (!row || row.done || !row.meetingDate || !row.familyDirectoryId) return false;
  return (state?.temporaryVisits || []).some((other) => other.id !== row.id && !other.done && other.familyDirectoryId === row.familyDirectoryId && other.meetingDate === row.meetingDate);
}

function scheduledCard(rows) {
  const first = rows[0];
  const finished = (showingScheduled() && archiveOpen) || rows.every((row) => row.done);
  const stops = rows.map((row) => {
    const conflict = visitConflicts(row) ? ` · Conflict` : "";
    const mark = finished || row.done
      ? `<span class="visited-check" aria-label="Visited">✓</span>`
      : `<button type="button" class="mark-visited" data-action="complete-temporary" data-id="${esc(row.id)}" aria-label="Confirm visit">✓</button>`;
    return `<div class="scheduled-stop"><small>${esc(row.familyName)}${row.meeting ? ` · ${esc(row.meeting)}` : ""}${conflict}</small>${mark}</div>`;
  }).join("");
  return `<div class="person ${finished ? "visited" : "scheduled"}" data-action="open-scheduled-adult" data-id="${esc(first.adultDirectoryId)}" data-member="${esc(first.adultMember)}">
    <strong>${esc(first.adultName)}</strong>
    <span class="pill companion-pair">Companion</span>
    <small class="companion-who">${esc(first.youthName || "")}</small>
    ${stops}
  </div>`;
}

function scheduledListMarkup() {
  const groups = scheduledGroups();
  if (!groups.length) {
    return `<p class="empty">${search.trim() ? "No scheduled visits match this search." : archiveOpen ? "No finished temporary visits." : "No visits are scheduled."}</p>`;
  }
  return groups.map((group) => scheduledCard(group.rows)).join("");
}

function temporaryDayMarkup(iso) {
  const groups = [];
  for (const row of temporaryVisitsOn(iso)) {
    const key = `${row.adultDirectoryId}|${row.adultMember}|${String(row.youthName || "").trim().toLowerCase()}`;
    let group = groups.find((item) => item.key === key);
    if (!group) {
      group = { key, rows: [] };
      groups.push(group);
    }
    group.rows.push(row);
  }
  return groups.map((group) => scheduledCard(group.rows)).join("") + leaderOutingDayMarkup(iso);
}

function leaderOutingsOn(iso) {
  return (state?.leaderOutings || []).filter((row) => !row.done && row.meetingDate === iso);
}

function leaderOutingDayMarkup(iso) {
  return leaderOutingsOn(iso).map((row) => {
    const companions = (row.companions || []).filter(Boolean).join(" · ");
    const person = (state?.people || []).find((item) => item.id === row.leaderPersonId);
    const action = person ? ` data-action="select-person" data-id="${esc(person.id)}"` : "";
    const when = [companions, row.targetLabel, row.meeting].filter(Boolean).join(" · ");
    return `<div class="person scheduled leader-outing-day"${action}>
      <span class="role-kicker">Temporary visit</span>
      <strong>${esc(row.leaderName)}</strong>
      <small>${esc(when)}</small>
    </div>`;
  }).join("");
}

function visibleAssignments() {
  const needle = search.trim().toLowerCase();
  return youthVisits()
    .filter((person) => !personIsArchived(person))
    .filter((person) => {
      if (!needle) return true;
      const name = nameKey(person).toLowerCase();
      const household = String(person.household || "").toLowerCase();
      const address = String(person.sheetColumns?.Address || "").toLowerCase();
      return name.includes(needle) || household.includes(needle) || address.includes(needle);
    })
    .sort((a, b) => nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" }));
}

function assignmentListMarkup() {
  const people = visibleAssignments();
  if (!people.length) return `<p class="empty">No assignments${search.trim() ? " match this search" : ""}.</p>`;
  return `<div class="ministering-cards assignment-cards">${people.map((person) => roleCard(person, "Assignment")).join("")}</div>`;
}

function youthTextRows() {
  if (page !== "youth" || dayFilter) return [];
  if (showingScheduled()) return scheduledRows();
  if (showingAssignments()) return visibleAssignments();
  if (showingYouthLists()) return youthVisibleEntries();
  return filteredPeople();
}

function phonesInRow(row) {
  if (!row || typeof row !== "object") return [];
  if (row.kind === "leader") return [phoneForName(row.name, row.phone)];
  if (row.person) return [phoneForName(nameKey(row.person), row.person.phone)];
  if (Array.isArray(row.pairs) && row.name) return [phoneForName(row.name)];
  if (row.adultName || row.familyName) return [phoneForName(row.adultName), phoneForName(row.youthName)];
  if (row.id) return [phoneForName(nameKey(row), row.phone)];
  return [];
}

function youthGroupPhones() {
  const seen = new Set();
  const numbers = [];
  for (const row of youthTextRows()) {
    for (const number of phonesInRow(row)) {
      if (!number || seen.has(number)) continue;
      seen.add(number);
      numbers.push(number);
    }
  }
  return numbers;
}

function youthGroupTextControl() {
  if (page !== "youth" || dayFilter || !youthTextRows().length) return "";
  const href = groupTextHref(youthGroupPhones());
  if (!href) return `<button type="button" class="tiny" data-action="group-text">Text</button>`;
  const count = youthGroupPhones().length;
  return `<a class="tiny group-text" data-contact="text" href="${esc(href)}" aria-label="Text ${count} ${count === 1 ? "person" : "people"}">Text</a>`;
}

function elderPhone(person) {
  return phoneForName(nameKey(person), person.phone)
    || smsNumber(directoryPhoneForName(nameKey(person)))
    || smsNumber(directoryPhoneForName(person.displayName));
}

function elderGroupPhones() {
  const seen = new Set();
  const numbers = [];
  for (const person of filteredPeople()) {
    const number = elderPhone(person);
    if (!number || seen.has(number)) continue;
    seen.add(number);
    numbers.push(number);
  }
  return numbers;
}

function elderTextScreen() {
  return page !== "youth" && page !== "directory" && view === "people" && !inbox && viewAll && officeFilter === "Elder" && !cardSolo && !notifyList;
}

function groupTextControls(numbers) {
  if (!numbers.length) return `<button type="button" class="tiny" data-action="group-text">Text</button>`;
  const key = numbers.join(",");
  if (sentElderTextKey && key !== sentElderTextKey) sentElderTexts = new Set();
  sentElderTextKey = key;
  const batches = [];
  for (let index = 0; index < numbers.length; index += SMS_GROUP_RECIPIENTS) {
    batches.push(numbers.slice(index, index + SMS_GROUP_RECIPIENTS));
  }
  const links = batches.map((batch, index) => {
    const href = groupTextHref(batch);
    const label = batches.length === 1 ? "Text" : `Text ${index + 1}`;
    const count = batch.length;
    const sent = sentElderTexts.has(index);
    const detail = sent ? "sent" : `${count} ${count === 1 ? "person" : "people"}`;
    return `<a class="tiny group-text${sent ? " sent" : ""}" data-contact="text" data-group="${index}" href="${esc(href)}" aria-pressed="${sent}" aria-label="${esc(`${label}, ${detail}`)}">${label}</a>`;
  }).join("");
  return `<span class="group-texts">${links}</span>`;
}

function elderGroupTextControl() {
  if (page === "youth" || !viewAll || officeFilter !== "Elder" || !filteredPeople().length) return "";
  return groupTextControls(elderGroupPhones());
}

function youthListTitle() {
  if (youthList === "none") return "None";
  if (youthList === "companions") return "Companion";
  return YOUTH_LISTS.find(([id]) => id === youthList)?.[1] || "All";
}

function youthWithoutCompanions(quorum = "all") {
  const needle = search.trim().toLowerCase();
  return youthMembers(quorum)
    .filter((person) => !hasCompanionPair(nameKey(person)))
    .filter((person) => !needle || nameKey(person).toLowerCase().includes(needle))
    .sort((a, b) => nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" }));
}

function youthRosterEntries(quorum, section) {
  const leadership = state?.youthLeadership?.[quorum] || [];
  const entries = [];
  const used = new Set();
  leadership.forEach((row, index) => {
    if (row.section !== section) return;
    const name = String(row.name || "").trim();
    if (!name) return;
    const key = name.toLowerCase();
    if (used.has(key)) return;
    used.add(key);
    const person = youthMembers(quorum).find((item) => nameKey(item).trim().toLowerCase() === key);
    if (person) entries.push({ kind: "person", person, role: row.role });
    else entries.push({ kind: "leader", name, role: row.role, quorum, index });
  });
  if (section === "presidency") {
    for (const person of youthMembers(quorum)) {
      const key = nameKey(person).trim().toLowerCase();
      if (used.has(key)) continue;
      used.add(key);
      entries.push({ kind: "person", person, role: person.priesthood || "" });
    }
  }
  return entries;
}

function youthEntryName(entry) {
  return entry.kind === "person" ? nameKey(entry.person) : entry.name;
}

function youthEntryVisible(entry) {
  const needle = search.trim().toLowerCase();
  if (needle && !youthEntryName(entry).toLowerCase().includes(needle)) return false;
  if (officeFilter !== "all") {
    if (entry.kind !== "person" || entry.person.priesthood !== officeFilter) return false;
  }
  return true;
}

function ministeringForYouth(name) {
  const key = String(name || "").trim().toLowerCase();
  const visits = youthVisits().filter((person) => String(person.assigned?.[0] || "").trim().toLowerCase() === key);
  const companion = visits.map((person) => person.assigned?.[1]).find((item) => String(item || "").trim()) || "";
  return { companion, families: visits };
}

function ministeringCompanionValue(person, families) {
  const fromVisit = (families || []).map((item) => item.assigned?.[1]).find((item) => String(item || "").trim());
  return fromVisit || person.sheetColumns?.Companion || "";
}

function ministeringRows(quorum) {
  const needle = search.trim().toLowerCase();
  return youthMembers(quorum)
    .map((person) => ({ person, ...ministeringForYouth(nameKey(person)) }))
    .filter((row) => {
      if (officeFilter !== "all" && row.person.priesthood !== officeFilter) return false;
      if (!needle) return true;
      const haystack = [nameKey(row.person), row.companion, ...row.families.map((person) => nameKey(person))].join(" ").toLowerCase();
      return haystack.includes(needle);
    })
    .sort((a, b) => nameKey(a.person).localeCompare(nameKey(b.person), "en", { sensitivity: "base" }));
}

function findPersonByName(name) {
  const key = String(name || "").trim().toLowerCase();
  if (!key) return null;
  return (state?.people || []).find((person) => nameKey(person).trim().toLowerCase() === key) || null;
}

function mapsHref(address) {
  const query = String(address || "").replace(/\s+/g, " ").trim();
  if (!query) return "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(query)}`;
}

function addressPill(address) {
  const text = String(address || "").trim();
  const href = mapsHref(text);
  if (!href) return "";
  return `<a class="tiny address-pill" href="${esc(href)}" target="_blank" rel="noopener noreferrer">Map</a>`;
}

function contactLines(person) {
  if (!person) return "";
  const parts = [];
  const household = linkedNameButtons(person.household, `data-person="${esc(person.id)}"`);
  const address = String(person.sheetColumns?.Address || "").trim();
  const phone = String(person.phone || "").trim();
  const email = String(person.email || "").trim();
  if (household) parts.push(`<span class="contact-line name-links">${household}</span>`);
  if (address) parts.push(`<small class="contact-line">${esc(address)}</small>`);
  if (phone) parts.push(`<small class="contact-line">${esc(phone)}</small>`);
  if (email) parts.push(`<small class="contact-line">${esc(email)}</small>`);
  return parts.join("");
}

function linkedNameButtons(text, hint = "") {
  return String(text || "").split(/\n/).map((line) => line.trim()).filter(Boolean).map((name) => `<button type="button" class="name-link" data-action="open-name" data-name="${esc(name)}" ${hint}>${esc(name)}</button>`).join("");
}

function householdLine(person) {
  const names = linkedNameButtons(person?.household, `data-person="${esc(person?.id || "")}"`);
  if (!names) return "";
  return `<div class="household-line"><span>Household</span>${names}</div>`;
}

function personHouseholdField(person) {
  const entry = ministerDirectoryEntry(person);
  const names = linkedNameButtons(person?.household, `data-person="${esc(person?.id || "")}"`);
  if (!entry) return householdLine(person);
  return `<form class="assign-row household-membership" data-form="directory-home" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}">
    <span>Household</span>
    <select name="household" aria-label="Household">${directoryHouseholdOptions(entry.directoryId)}</select>
  </form>${names ? `<div class="household-line">${names}</div>` : ""}`;
}

function cardBackButton() {
  if (!cardTrail.length) return "";
  return `<button type="button" class="ghost card-back" data-action="card-back">Back</button>`;
}

function captureCard(origin = {}) {
  return {
    page,
    personId: origin.personId || selectedPersonId || "",
    directoryId: origin.directoryId || directoryFocus?.directoryId || "",
    member: origin.member || directoryFocus?.member || "",
    youthList,
    view,
    dayFilter,
    companionName: selectedCompanionName,
    cardSolo,
    statusFilter,
    archiveOpen,
    viewAll,
    search,
    officeFilter,
    assigneeFilter,
    notifyList,
    directoryFilter,
    scrollY: window.scrollY,
    listScroll: document.querySelector("#person-list")?.scrollTop || 0,
  };
}

function restoreCard(spot) {
  page = spot.page;
  selectedPersonId = spot.personId || null;
  directoryFocus = spot.directoryId ? { directoryId: spot.directoryId, member: spot.member } : null;
  directoryAdding = false;
  youthList = spot.youthList;
  view = spot.view || "people";
  if ("dayFilter" in spot) dayFilter = spot.dayFilter || "";
  if ("companionName" in spot) selectedCompanionName = spot.companionName || "";
  if ("cardSolo" in spot) cardSolo = Boolean(spot.cardSolo);
  if ("statusFilter" in spot) statusFilter = spot.statusFilter || "all";
  if ("archiveOpen" in spot) archiveOpen = Boolean(spot.archiveOpen);
  if ("viewAll" in spot) viewAll = Boolean(spot.viewAll);
  if ("search" in spot) search = spot.search || "";
  if ("officeFilter" in spot) officeFilter = spot.officeFilter || "all";
  if ("assigneeFilter" in spot) assigneeFilter = spot.assigneeFilter || "";
  if ("notifyList" in spot) notifyList = Boolean(spot.notifyList);
  if ("directoryFilter" in spot) directoryFilter = spot.directoryFilter || "all";
  detailForm = null;
  inbox = "";
  pendingListScroll = spot.listScroll || 0;
  pendingWindowScroll = spot.scrollY || 0;
  render();
}

function nameFold(value) {
  return String(value || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
}

function givenFold(value) {
  const raw = String(value || "").trim();
  const comma = raw.indexOf(",");
  return nameFold(comma === -1 ? raw : raw.slice(comma + 1));
}

function directoryRecordForPerson(person) {
  if (!person) return null;
  const name = nameKey(person);
  return (state?.directory || []).find((row) => directoryNameMatches(row.name, name) || (row.members || []).some((member) => directoryNameMatches(directoryPersonName(row, member), name))) || null;
}

function resolveDirectoryEntry(label, hint) {
  const wanted = nameFold(label);
  if (!wanted) return null;
  const entries = directoryEntries();
  const exact = entries.filter((entry) => nameFold(entry.name) === wanted || nameFold(entry.member) === wanted);
  if (exact.length === 1) return exact[0];
  const homes = [];
  const addHome = (row) => {
    if (row && !homes.some((item) => item.id === row.id)) homes.push(row);
  };
  if (hint?.directoryId) addHome((state?.directory || []).find((row) => row.id === hint.directoryId));
  if (hint?.personId) addHome(directoryRecordForPerson((state?.people || []).find((person) => person.id === hint.personId)));
  for (const row of homes) {
    const matches = (row.members || []).filter((member) => {
      const full = directoryPersonName(row, member);
      return nameFold(member) === wanted || nameFold(full) === wanted || givenFold(full) === wanted;
    });
    if (matches.length === 1) {
      return { name: directoryPersonName(row, matches[0]), member: matches[0], directoryId: row.id, household: row.name, record: row };
    }
  }
  const byHousehold = (state?.directory || []).find((row) => nameFold(row.name) === wanted);
  if (byHousehold?.members?.length === 1) {
    const member = byHousehold.members[0];
    return { name: directoryPersonName(byHousehold, member), member, directoryId: byHousehold.id, household: byHousehold.name, record: byHousehold };
  }
  if (byHousehold?.members?.length) {
    const head = String(label || "").split("&")[0].trim();
    const member = (byHousehold.members || []).find((item) => directoryNameMatches(directoryPersonName(byHousehold, item), head)) || byHousehold.members[0];
    return { name: directoryPersonName(byHousehold, member), member, directoryId: byHousehold.id, household: byHousehold.name, record: byHousehold };
  }
  const given = entries.filter((entry) => givenFold(entry.name) === wanted || nameFold(entry.member) === wanted);
  return given.length === 1 ? given[0] : (exact[0] || null);
}

function resolveRosterPerson(label, entry) {
  const people = state?.people || [];
  if (entry) {
    const match = people.find((person) => directoryNameMatches(nameKey(person), entry.name) || directoryNameMatches(person.displayName, entry.name));
    if (match) return match;
  }
  const wanted = nameFold(label);
  const exact = people.filter((person) => nameFold(nameKey(person)) === wanted || givenFold(nameKey(person)) === wanted);
  return exact.length === 1 ? exact[0] : null;
}

function rosterPageFor(person) {
  return isYouthMember(person) || isYouthVisit(person) ? "youth" : "elders";
}

function openLinkedName(label, hint) {
  const entry = resolveDirectoryEntry(label, hint);
  const roster = resolveRosterPerson(label, entry);
  let destination = null;
  if (page !== "directory" && roster) destination = { kind: "person", page: rosterPageFor(roster), personId: roster.id };
  else if (entry) destination = { kind: "directory", directoryId: entry.directoryId, member: entry.member };
  else if (roster) destination = { kind: "person", page: rosterPageFor(roster), personId: roster.id };
  if (!destination) return;
  const sameDirectory = destination.kind === "directory" && page === "directory" && directoryFocus?.directoryId === destination.directoryId && directoryFocus?.member === destination.member;
  const samePerson = destination.kind === "person" && page === destination.page && selectedPersonId === destination.personId;
  if (sameDirectory || samePerson) return;
  cardTrail.push(captureCard(hint));
  detailForm = null;
  directoryAdding = false;
  inbox = "";
  if (destination.kind === "directory") {
    page = "directory";
    directoryFocus = { directoryId: destination.directoryId, member: destination.member };
  } else {
    page = destination.page;
    selectedPersonId = destination.personId;
    view = "people";
  }
  pendingWindowScroll = 0;
  render();
}

function openNoticeCard(personId, name) {
  const person = (state?.people || []).find((item) => item.id === personId);
  if (!person) {
    openLinkedName(name, { personId: personId || "" });
    scrollDetailCard();
    return;
  }
  const nextPage = rosterPageFor(person);
  const same = page === nextPage && selectedPersonId === person.id && view === "people" && !inbox;
  if (!same) {
    cardTrail.push(captureCard());
    page = nextPage;
    selectedPersonId = person.id;
    view = "people";
    detailForm = null;
    directoryAdding = false;
    inbox = "";
    archiveChoicesFor = "";
    render();
  }
  scrollDetailCard();
}

function scrollDetailCard() {
  if (!window.matchMedia("(max-width: 800px)").matches) return;
  requestAnimationFrame(() => {
    document.querySelector("#person-detail, #companion-detail")?.scrollIntoView({ block: "start" });
  });
}

function scrollYouthSelection() {
  requestAnimationFrame(() => {
    const summary = document.querySelector("#app .summary");
    if (!summary) return;
    const top = summary.getBoundingClientRect().top + window.scrollY;
    window.scrollTo(0, Math.max(0, top - 8));
  });
}

function openLeaderCard(personId) {
  const person = (state?.people || []).find((item) => item.id === personId);
  if (!person) return;
  const same = page === "youth" && selectedPersonId === person.id && view === "people" && !inbox;
  if (!same) {
    cardTrail.push(captureCard());
    selectedCompanionName = "";
    directoryFocus = null;
    directoryAdding = false;
    selectedPersonId = person.id;
    view = "people";
    detailForm = null;
    directoryAdding = false;
    inbox = "";
    archiveChoicesFor = "";
    render();
  }
  scrollYouthSelection();
}

function directoryMemberKey(member) {
  return String(member || "").replace(/\s+/g, " ").trim().toLowerCase().replace(/\./g, "");
}

function directoryWantsYouth(record, member) {
  return Boolean(record?.memberYouthHome?.[directoryMemberKey(member)]);
}

function directoryYouthDays(record, member) {
  const days = record?.memberYouthDays?.[directoryMemberKey(member)];
  return Array.isArray(days) ? days : [];
}

function youthHelpForDay(iso) {
  const rows = [];
  for (const entry of directoryEntries()) {
    for (const day of directoryYouthDays(entry.record, entry.member)) {
      if (day.date === iso) rows.push({ ...entry, date: day.date, youth: day.youth || [], visits: day.visits || [] });
    }
  }
  return rows.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

function directoryPersonName(record, member) {
  const given = String(member || "").replace(/\s*\(out-of-unit\)\s*/ig, " ").replace(/\s+/g, " ").trim();
  if (!given) return "";
  if (given.includes(",")) return given;
  const last = String(record?.name || "").split(",")[0].trim();
  if (last && given.toLowerCase().endsWith(` ${last.toLowerCase()}`)) {
    const first = given.slice(0, given.length - last.length).trim();
    if (first) return `${last}, ${first}`;
  }
  return last ? `${last}, ${given}` : given;
}

function directoryEntries() {
  const people = [];
  for (const row of state?.directory || []) {
    for (const member of row.members || []) {
      const name = directoryPersonName(row, member);
      if (!name) continue;
      people.push({ name, member, directoryId: row.id, household: row.name, record: row });
    }
  }
  return people.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }) || a.household.localeCompare(b.household, "en", { sensitivity: "base" }));
}

function directoryFocusedEntry() {
  if (!directoryFocus?.directoryId || !directoryFocus.member) return null;
  const record = (state?.directory || []).find((row) => row.id === directoryFocus.directoryId);
  if (!record || !(record.members || []).includes(directoryFocus.member)) return null;
  return {
    record,
    member: directoryFocus.member,
    name: directoryPersonName(record, directoryFocus.member),
    household: record.name,
    directoryId: record.id,
  };
}

function directoryPeople() {
  const people = [];
  const seen = new Set();
  for (const row of state?.directory || []) {
    for (const member of row.members || []) {
      const name = directoryPersonName(row, member);
      const key = name.toLowerCase();
      if (!name || seen.has(key)) continue;
      seen.add(key);
      people.push({ name, directoryId: row.id, member, companion: directoryCompanionFor(name) });
    }
  }
  return people.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

function companionValues(value) {
  if (Array.isArray(value)) return value.map((item) => String(item || "").trim()).filter(Boolean);
  const text = String(value || "").trim();
  return text ? [text] : [];
}

function directoryCompanionNames(fullName) {
  const names = [];
  const add = (value) => {
    const text = String(value || "").trim();
    if (text && !names.some((item) => directoryNameMatches(item, text))) names.push(text);
  };
  const key = String(fullName || "").trim().toLowerCase();
  if (key) {
    for (const row of state?.directory || []) {
      for (const member of row.members || []) {
        if (directoryPersonName(row, member).toLowerCase() !== key) continue;
        for (const companion of companionValues(row.memberCompanions?.[directoryMemberKey(member)])) add(companion);
      }
    }
  }
  for (const person of state?.people || []) {
    if (person.list === "youth") continue;
    const companion = person.sheetColumns?.Companion;
    if (companion && directoryNameMatches(nameKey(person), fullName)) add(companion);
  }
  const youth = (state?.people || []).find((person) => (person.group === "priests" || person.group === "teachers") && directoryNameMatches(nameKey(person), fullName));
  if (youth?.sheetColumns?.Companion) add(youth.sheetColumns.Companion);
  return names;
}

function savedCompanionNames(entry) {
  return companionValues(entry?.record?.memberCompanions?.[directoryMemberKey(entry?.member)]);
}

function directoryCompanionFor(fullName) {
  const names = directoryCompanionNames(fullName);
  return names.length === 1 ? names[0] : "";
}

function pairedCompanionName(fullName) {
  return directoryCompanionNames(fullName)[0] || "";
}

function directorySavedVisits(entry) {
  const key = directoryMemberKey(entry?.member);
  const saved = entry?.record?.memberVisits?.[key];
  return Array.isArray(saved) ? saved : [];
}

function directoryAssignedVisits(entry) {
  return directorySavedVisits(entry).map((item) => String(item?.label || "").trim()).filter(Boolean);
}

function directoryVisitLine(entry) {
  const saved = directorySavedVisits(entry);
  const extra = directoryVisitNames(entry.name).filter((name) => !saved.some((item) => directoryNameMatches(item.label, name)));
  if (!extra.length) return "";
  return `<div class="companion-saved"><span>Visiting</span>${directoryNameLinks(extra, entry)}</div>`;
}

function directoryMinistryPeople(entry) {
  const key = directoryMemberKey(entry?.member);
  const saved = entry?.record?.memberMinistryPeople?.[key];
  return Array.isArray(saved) ? saved : [];
}

function ministryHouseholdChoices(entry) {
  const taken = new Set(directorySavedVisits(entry).map((item) => item.directoryId).filter(Boolean));
  return (state?.directory || [])
    .filter((row) => row.id !== entry.directoryId && !taken.has(row.id))
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" }))
    .map((row) => ({ value: row.id, label: row.name }));
}

function ministryPersonChoices(entry) {
  const taken = directoryMinistryPeople(entry);
  return directoryPeople()
    .filter((person) => !directoryNameMatches(person.name, entry.name))
    .filter((person) => !taken.some((item) => directoryNameMatches(item.label, person.name)))
    .map((person) => ({ value: person.name, label: person.name }));
}

function consistentVisitCopy(item) {
  const visited = String(item?.lastVisited || "");
  const visitedOk = /^\d{4}-\d{2}-\d{2}$/.test(visited);
  if (visitedOk && quarterKey(visited) === quarterKey(clientToday())) {
    const [year, month, day] = visited.split("-");
    return { text: `Visited this quarter ${Number(month)}/${Number(day)}/${year}`, tone: "current" };
  }
  const scheduled = String(item?.scheduledDate || "");
  if (/^\d{4}-\d{2}-\d{2}$/.test(scheduled)) {
    const when = item.meeting || `${Number(scheduled.slice(5, 7))}/${Number(scheduled.slice(8, 10))}`;
    return { text: `Scheduled ${when}`, tone: "current" };
  }
  if (!visitedOk) return { text: "No visit this quarter", tone: "due" };
  const [year, month, day] = visited.split("-");
  return { text: `Last visited ${Number(month)}/${Number(day)}/${year}`, tone: "earlier" };
}

function companionAddChoices(entry) {
  const saved = savedCompanionNames(entry);
  const names = directoryPeople()
    .map((person) => person.name)
    .filter((name) => !directoryNameMatches(name, entry.name))
    .filter((name) => !saved.some((item) => directoryNameMatches(item, name)));
  for (const member of state?.presidency || []) {
    const name = String(member?.name || "").trim();
    if (!name || names.some((item) => directoryNameMatches(item, name)) || saved.some((item) => directoryNameMatches(item, name))) continue;
    if (directoryNameMatches(name, entry.name)) continue;
    names.push(name);
  }
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  return names.map((name) => ({ value: name, label: name }));
}

function consistentChoices(entry, kind) {
  if (kind === "ministry-household") return ministryHouseholdChoices(entry);
  if (kind === "ministry-person") return ministryPersonChoices(entry);
  return companionAddChoices(entry);
}

function consistentNameHit(label, needle) {
  const fold = (value) => String(value || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  const raw = String(label || "");
  const keys = [fold(raw)];
  const comma = raw.indexOf(",");
  if (comma !== -1) keys.push(fold(`${raw.slice(comma + 1)} ${raw.slice(0, comma)}`));
  return keys.some((key) => key.includes(needle));
}

function ministryEntryFromForm(form) {
  const record = (state?.directory || []).find((row) => row.id === form?.dataset.id);
  if (!record) return null;
  const member = form.dataset.member || "";
  return { record, member, name: directoryPersonName(record, member), directoryId: record.id, household: record.name };
}

function showConsistentMatches(input) {
  const host = input.closest(".consistent-find");
  const menu = host?.querySelector(".consistent-matches");
  if (!host || !menu) return;
  const needle = input.value.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  document.querySelectorAll(".consistent-matches").forEach((other) => {
    if (other !== menu) {
      other.hidden = true;
      other.innerHTML = "";
    }
  });
  const entry = ministryEntryFromForm(host);
  const hits = entry ? consistentChoices(entry, host.dataset.form).filter((item) => !needle || consistentNameHit(item.label, needle)) : [];
  menu.hidden = false;
  menu.innerHTML = hits.length
    ? hits.map((item) => `<button type="button" data-action="consistent-pick" data-value="${esc(item.value)}">${esc(item.label)}</button>`).join("")
    : `<p class="consistent-more">No matches</p>`;
  placeConsistentMenu(menu);
}

function placeConsistentMenu(menu) {
  const viewport = window.visualViewport;
  const keyboard = viewport ? Math.max(0, window.innerHeight - viewport.height - viewport.offsetTop) : 0;
  menu.style.bottom = `${keyboard + 8}px`;
}

function pickConsistent(button) {
  const host = button.closest(".consistent-find");
  const value = button.dataset.value;
  if (!host || !value) return;
  const kind = host.dataset.form;
  const body = { directoryId: host.dataset.id, member: host.dataset.member };
  const path = kind === "ministry-household" ? "/api/directory/visits" : kind === "ministry-person" ? "/api/directory/ministry-person" : "/api/directory/companion";
  if (kind === "ministry-household") body.householdId = value;
  else if (kind === "ministry-person") body.person = value;
  else body.companion = value;
  post(path, body).then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function householdVisitLinks(directoryId, label) {
  const record = (state?.directory || []).find((row) => row.id === directoryId);
  const phone = String(record?.phone || "").trim();
  if (!phone) return "";
  const text = `sms:${phone}?&body=`;
  return `<a class="tiny" data-contact="call" href="tel:${esc(phone)}">Call</a><a class="tiny" data-contact="text" href="${esc(text)}" aria-label="Text ${esc(label)}">Text</a>`;
}

function consistentSelect(kind, label, directoryId, member, choices) {
  const options = choices.map((item) => `<option value="${esc(item.value)}">${esc(item.label)}</option>`).join("");
  return `<form class="consistent-select" data-form="${kind}" data-id="${esc(directoryId)}" data-member="${esc(member)}">
    <span>${esc(label)}</span>
    <select aria-label="${esc(label)}"><option value="">—</option>${options}</select>
  </form>`;
}

function consistentFind(kind, label, directoryId, member) {
  return `<div class="consistent-find" data-form="${kind}" data-id="${esc(directoryId)}" data-member="${esc(member)}">
    <input class="consistent-find-input" type="text" placeholder="${esc(label)}" aria-label="${esc(label)}" aria-autocomplete="list" role="combobox" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" inputmode="text" enterkeyhint="done" readonly>
    <div class="consistent-matches" hidden></div>
  </div>`;
}

function consistentAssignmentRow(entry, item, kind) {
  const note = consistentVisitCopy(item);
  const target = esc(item.directoryId || "");
  const person = esc(item.member || "");
  const label = esc(item.label || "");
  const remove = kind === "person"
    ? `<button type="button" class="tiny" data-action="remove-ministry-person" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" data-household="${target}" data-person="${person}" data-label="${label}">Remove</button>`
    : `<button type="button" class="tiny" data-action="remove-directory-visit" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" data-household="${target}" data-label="${label}">Remove</button>`;
  const scheduled = /^\d{4}-\d{2}-\d{2}$/.test(item.scheduledDate || "");
  const call = householdVisitLinks(item.directoryId, item.label || "");
  const check = `<button type="button" class="mark-visited" data-action="log-consistent-visit" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" data-kind="${kind}" data-target="${target}" data-person="${person}" data-label="${label}" aria-label="Log this quarter's visit for ${label}">✓</button>`;
  const actions = `<span class="consistent-actions">${call}${check}${remove}</span>`;
  const controls = scheduled
    ? actions
    : `<div class="consistent-when" data-kind="${kind}" data-target="${target}" data-person="${person}" data-label="${label}">
      <input name="date" type="date" aria-label="Quarter visit date for ${label}">
      <input name="time" type="time" aria-label="Quarter visit time for ${label}">
      ${actions}
    </div>`;
  return `<div class="consistent-assignment">
    <div class="consistent-head">
      <button type="button" class="name-link" data-action="open-name" data-name="${label}" data-directory="${esc(entry.directoryId)}" data-member="${esc(entry.member)}">${label}</button>
      <span class="consistent-quarter ${note.tone}">${esc(note.text)}</span>
    </div>
    ${controls}
  </div>`;
}

function isYouthLeader(person) {
  if (!person) return false;
  return youthLeaders().some((entry) => directoryNameMatches(entry.name, nameKey(person)) || directoryNameMatches(entry.name, person.displayName));
}

function leaderOutingsFor(person) {
  return (state?.leaderOutings || []).filter((row) => row.leaderPersonId === person.id || directoryNameMatches(row.leaderName, nameKey(person)) || directoryNameMatches(row.leaderName, person.displayName));
}

function quorumCompanionNames(quorum, leader) {
  return youthMembers(quorum)
    .filter((person) => person.id !== leader.id && !directoryNameMatches(nameKey(person), nameKey(leader)))
    .map((person) => nameKey(person))
    .filter(Boolean)
    .sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
}

function outingCompanionSelect(quorum, leader, which, disabled) {
  const label = which === "second" ? "Second temporary companion" : "Temporary companion";
  const names = quorumCompanionNames(quorum, leader);
  const off = disabled ? " disabled" : "";
  return `<label>${label} <select aria-label="${label}"${off}><option value="">—</option>${names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("")}</select></label>`;
}

function outingHouseholdOptions() {
  const rows = (state?.directory || []).slice().sort((a, b) => String(a.name || "").localeCompare(String(b.name || ""), "en", { sensitivity: "base" }));
  return `<option value="">—</option>${rows.map((row) => `<option value="${esc(row.id)}">${esc(row.name || "Household")}</option>`).join("")}`;
}

function outingPersonOptions(leader) {
  const people = directoryEntries().filter((entry) => !directoryNameMatches(entry.name, nameKey(leader)) && !directoryNameMatches(entry.name, leader.displayName));
  return `<option value="">—</option>${people.map((entry) => `<option value="${esc(`${entry.directoryId}|${entry.member}`)}">${esc(entry.name)}</option>`).join("")}`;
}

function joinedNames(names) {
  const list = names.filter(Boolean);
  if (list.length <= 1) return list[0] || "";
  if (list.length === 2) return `${list[0]} and ${list[1]}`;
  return `${list.slice(0, -1).join(", ")}, and ${list[list.length - 1]}`;
}

function outingQuarterLabel(row) {
  const quarter = row.quarter || quarterKey(row.meetingDate);
  if (quarter && quarter === quarterKey(clientToday())) return "this quarter";
  const match = String(quarter || "").match(/^(\d{4})-(\d)$/);
  if (match) return `Q${match[2]} ${match[1]}`;
  return "that quarter";
}

function outingArchiveLine(row) {
  const visited = (row.visitedPeople || []).filter(Boolean);
  const names = visited.length ? visited : [row.targetLabel].filter(Boolean);
  const went = (row.visitors || []).filter(Boolean);
  const visitors = went.length ? went : [row.leaderName, ...(row.companions || [])].filter(Boolean);
  const verb = names.length === 1 ? "was" : "were";
  return `${joinedNames(names)} ${verb} visited ${outingQuarterLabel(row)}. ${joinedNames(visitors)} went.`;
}

function leaderOutingOpenRow(row) {
  const companions = (row.companions || []).filter(Boolean).join(" and ");
  const place = row.quorum === "teachers" ? "Teachers" : row.quorum === "priests" ? "Priests" : "";
  return `<div class="leader-outing-row">
    <p><strong>${esc(companions)}</strong>${place ? ` <span class="muted">${esc(place)}</span>` : ""}</p>
    <p>${esc(row.targetLabel)}${row.meeting ? ` · ${esc(row.meeting)}` : ""}</p>
    <div class="leader-outing-actions">
      <button type="button" class="mark-visited" data-action="complete-leader-outing" data-id="${esc(row.id)}" aria-label="Mark outing done">✓</button>
      <button type="button" class="text-button" data-action="remove-leader-outing" data-id="${esc(row.id)}">Remove</button>
    </div>
  </div>`;
}

function leaderOutingBlock(person, options = {}) {
  if (!isYouthLeader(person)) return "";
  const rows = leaderOutingsFor(person).filter((row) => row.quorum !== "brother");
  const open = rows.filter((row) => !row.done).sort((a, b) => String(a.meetingDate).localeCompare(String(b.meetingDate)) || String(a.meetingTime).localeCompare(String(b.meetingTime)));
  const done = rows.filter((row) => row.done).sort((a, b) => String(b.meetingDate).localeCompare(String(a.meetingDate)) || String(b.meetingTime).localeCompare(String(a.meetingTime)));
  const heading = options.heading !== false ? `<h3>Temporary visit</h3>` : "";
  return `<section class="leader-outing">
    ${heading}
    <form data-form="leader-outing" data-person="${esc(person.id)}">
      <div class="quorum-choice">
        <label><input type="radio" name="quorum" value="priests" checked> Priests</label>
        <label><input type="radio" name="quorum" value="teachers"> Teachers</label>
      </div>
      <div data-quorum-panel="priests">
        ${outingCompanionSelect("priests", person, "first", false)}
        ${outingCompanionSelect("priests", person, "second", false)}
      </div>
      <div data-quorum-panel="teachers" hidden>
        ${outingCompanionSelect("teachers", person, "first", true)}
        ${outingCompanionSelect("teachers", person, "second", true)}
      </div>
      <label>Temporary household <select name="household" aria-label="Temporary household">${outingHouseholdOptions()}</select></label>
      <label>Or a person <select name="person" aria-label="Or a person">${outingPersonOptions(person)}</select></label>
      <div class="appointment-row">
        <input name="date" type="date" aria-label="Temporary visit date" required>
        <input name="time" type="time" aria-label="Temporary visit time" required>
        <button class="tiny primary" type="submit">Schedule temporary visit</button>
      </div>
    </form>
    ${open.map(leaderOutingOpenRow).join("")}
    ${done.map((row) => `<p class="leader-outing-archive">${esc(outingArchiveLine(row))}</p>`).join("")}
  </section>`;
}

function consistentRowOpen(item) {
  return !/^\d{4}-\d{2}-\d{2}$/.test(item?.scheduledDate || "");
}

function standingMinistryBlock(entry) {
  if (!entry?.record) return "";
  const companions = savedCompanionNames(entry).map((name) => `<span class="name-link">${esc(name)}</span>`).join("");
  const households = directorySavedVisits(entry);
  const people = directoryMinistryPeople(entry);
  const householdRows = households.map((item) => consistentAssignmentRow(entry, item, "household")).join("");
  const personRows = people.map((item) => consistentAssignmentRow(entry, item, "person")).join("");
  const schedule = [...households, ...people].some(consistentRowOpen)
    ? `<div class="schedule-once"><button type="button" class="tiny primary" data-action="schedule-consistent">Schedule</button></div>`
    : "";
  return `<div class="standing-ministry" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}">
    ${consistentSelect("directory-companion", "Companion", entry.directoryId, entry.member, companionAddChoices(entry))}
    ${companions ? `<div class="consistent-names">${companions}</div>` : ""}
    ${consistentSelect("ministry-household", "Household", entry.directoryId, entry.member, ministryHouseholdChoices(entry))}
    ${consistentSelect("ministry-person", "Person", entry.directoryId, entry.member, ministryPersonChoices(entry))}
    ${householdRows}
    ${personRows}
    ${schedule}
  </div>`;
}

function ministerCompanionOptions(person) {
  const names = [];
  const add = (name) => {
    const text = String(name || "").trim();
    if (!text || names.some((item) => directoryNameMatches(item, text))) return;
    if (directoryNameMatches(text, nameKey(person)) || directoryNameMatches(text, person.displayName)) return;
    names.push(text);
  };
  for (const other of eldersPeople()) {
    if (other.id === person.id) continue;
    add(nameKey(other));
  }
  for (const member of state?.presidency || []) add(member.name);
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  return `<option value="">—</option>${names.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("")}`;
}

function ministerOutingForm(person) {
  return `<form class="minister-outing" data-form="minister-outing" data-person="${esc(person.id)}">
    <label>Temporary companion <select name="companion" aria-label="Temporary companion" required>${ministerCompanionOptions(person)}</select></label>
    <label>Temporary household <select name="household" aria-label="Temporary household">${outingHouseholdOptions()}</select></label>
    <label>Or a person <select name="person" aria-label="Or a person">${outingPersonOptions(person)}</select></label>
    <div class="appointment-row">
      <input name="date" type="date" aria-label="Temporary visit date" required>
      <input name="time" type="time" aria-label="Temporary visit time" required>
      <button class="tiny primary" type="submit">Schedule temporary visit</button>
    </div>
  </form>`;
}

function ministerOutingRows(person) {
  const rows = leaderOutingsFor(person).filter((row) => row.quorum === "brother");
  const open = rows.filter((row) => !row.done).sort((a, b) => String(a.meetingDate).localeCompare(String(b.meetingDate)) || String(a.meetingTime).localeCompare(String(b.meetingTime)));
  const done = rows.filter((row) => row.done).sort((a, b) => String(b.meetingDate).localeCompare(String(a.meetingDate)) || String(b.meetingTime).localeCompare(String(a.meetingTime)));
  return `${open.map(leaderOutingOpenRow).join("")}${done.map((row) => `<p class="leader-outing-archive">${esc(outingArchiveLine(row))}</p>`).join("")}`;
}

function cardSegment(title, body) {
  return `<section class="card-segment"><h3>${esc(title)}</h3>${body}</section>`;
}

function ministerDirectoryEntry(person) {
  const found = directoryEntryForMinister(person);
  if (!found) return null;
  const record = (state?.directory || []).find((row) => row.id === found.directoryId);
  if (!record) return null;
  return { record, member: found.member, name: found.name, directoryId: found.directoryId, household: record.name };
}

function scheduledTemporaryHouseholds(entry) {
  const month = currentMonth();
  return (state?.temporaryVisits || []).filter((row) => !row.done && row.month === month && row.adultDirectoryId === entry.directoryId && row.adultMember === entry.member && row.familyDirectoryId);
}

function temporaryHouseholdLineFor(entry) {
  const rows = scheduledTemporaryHouseholds(entry);
  if (!rows.length) return "";
  return `<div class="companion-saved">${rows.map((row) => `<div class="companion-row temporary-listed">
    <span class="name-link">${esc(row.familyName)}</span>
    <span class="muted">${esc(row.meeting || "")}</span>
    <span class="listed-actions"><button type="button" class="tiny" data-action="remove-temporary-household" data-id="${esc(row.id)}">Remove</button></span>
  </div>`).join("")}</div>`;
}

function directoryVisitHomes(fullName) {
  return (state?.people || []).filter((person) => person.list === "youth" && (person.assigned || []).some((item) => directoryNameMatches(item, fullName)));
}

function directoryVisitNames(fullName) {
  const names = [];
  for (const person of directoryVisitHomes(fullName)) {
    const label = nameKey(person);
    if (label && !names.some((item) => directoryNameMatches(item, label))) names.push(label);
  }
  return names;
}

function nameVariants(value) {
  const raw = String(value || "").trim();
  const fold = (item) => String(item || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  const keys = [];
  const add = (item) => {
    const key = fold(item);
    if (key && !keys.includes(key)) keys.push(key);
  };
  add(raw);
  const comma = raw.indexOf(",");
  if (comma !== -1) add(`${raw.slice(comma + 1)} ${raw.slice(0, comma)}`);
  return keys;
}

let companionMarkState = null;
let companionMarkSet = null;

function peopleWithCompanions() {
  if (companionMarkState === state && companionMarkSet) return companionMarkSet;
  const set = new Set();
  const add = (value) => {
    for (const key of nameVariants(value)) set.add(key);
  };
  for (const row of state?.directory || []) {
    for (const member of row.members || []) {
      const key = member.trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
      const companions = companionValues(row.memberCompanions?.[key]);
      if (!companions.length) continue;
      add(directoryPersonName(row, member));
    }
  }
  for (const person of state?.people || []) {
    if (person.list === "youth") continue;
    if (person.sheetColumns?.Companion) add(nameKey(person));
  }
  companionMarkState = state;
  companionMarkSet = set;
  return set;
}

function hasCompanionPair(name) {
  const set = peopleWithCompanions();
  return nameVariants(name).some((key) => set.has(key));
}

function companionPill(name) {
  if (!hasCompanionPair(name)) return "";
  const who = directoryCompanionNames(name).join(" · ");
  return `<span class="pill companion-pair">Companion</span>${who ? `<small class="companion-who">${esc(who)}</small>` : ""}`;
}

function directoryEntryForMinister(person) {
  const name = nameKey(person);
  for (const row of state?.directory || []) {
    for (const member of row.members || []) {
      const fullName = directoryPersonName(row, member);
      if (!directoryNameMatches(fullName, name)) continue;
      return { directoryId: row.id, member, name: fullName };
    }
  }
  return null;
}

function canonicalCompanionName(value) {
  const raw = String(value || "").trim();
  if (!raw) return "";
  const match = directoryPeople().find((person) => directoryNameMatches(person.name, raw));
  return match?.name || raw;
}

function ministeringCompanionOptions(selected) {
  const names = directoryPeople().map((person) => person.name);
  for (const member of state?.presidency || []) {
    const name = String(member?.name || "").trim();
    if (!name || names.some((item) => directoryNameMatches(item, name))) continue;
    names.push(name);
  }
  if (selected && !names.some((name) => directoryNameMatches(name, selected))) names.push(selected);
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  const option = (name) => `<option value="${esc(name)}" ${name && directoryNameMatches(name, selected) ? "selected" : ""}>${esc(name || "—")}</option>`;
  return [`<option value="" ${selected ? "" : "selected"}>—</option>`, ...names.map(option)].join("");
}

function companionLine(person) {
  const names = directoryCompanionNames(nameKey(person));
  const selected = names.length === 1 ? names[0] : "";
  const saved = names.length > 1
    ? `<div class="companion-saved"><span>Companion</span>${names.map((name) => `<span class="name-link">${esc(name)}</span>`).join("")}</div>`
    : "";
  return `<form class="assign-row" data-form="ministering-companion">
    <span>Companion</span>
    <select name="companion" aria-label="Companion">${ministeringCompanionOptions(selected)}</select>
  </form>${saved}`;
}

function saveMinisteringCompanion(form) {
  const person = selectedPerson();
  if (!person) return;
  const companion = canonicalCompanionName(form.querySelector("[name=companion]")?.value || "");
  const entry = directoryEntryForMinister(person);
  const request = entry
    ? post("/api/directory/companion", { directoryId: entry.directoryId, member: entry.member, companion })
    : post(`/api/people/${person.id}/contact`, { companion });
  request.then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function noCompanionPill(name) {
  const youth = (state?.people || []).find((person) => (person.group === "priests" || person.group === "teachers") && nameVariants(nameKey(person)).some((key) => nameVariants(name).includes(key)));
  if (!youth || hasCompanionPair(name)) return "";
  return `<span class="pill no-companion">No companion</span>`;
}

function directoryNameMatches(left, right) {
  const fold = (value) => String(value || "").trim().toLowerCase().replace(/\./g, "").replace(/\s+/g, " ");
  const variants = (value) => {
    const raw = String(value || "").trim();
    const keys = [fold(raw)];
    const comma = raw.indexOf(",");
    if (comma !== -1) keys.push(fold(`${raw.slice(comma + 1)} ${raw.slice(0, comma)}`));
    return keys;
  };
  const rightKeys = new Set(variants(right));
  return variants(left).some((key) => key && rightKeys.has(key));
}

function directoryOptions(selected) {
  const names = directoryPeople().map((person) => person.name);
  if (selected && !names.some((name) => directoryNameMatches(name, selected))) names.push(selected);
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  return [`<option value="">—</option>`, ...names.map((name) => `<option value="${esc(name)}" ${directoryNameMatches(name, selected) ? "selected" : ""}>${esc(name)}</option>`)].join("");
}

function directoryMinister(name) {
  return (state?.people || []).find((person) => {
    if (isYouthVisit(person) || isYouthMember(person)) return false;
    return directoryNameMatches(nameKey(person), name) || directoryNameMatches(person.displayName, name);
  });
}

function directoryCompanionNotRequired(name) {
  const person = directoryMinister(name);
  if (!person) return false;
  return Boolean(person.onMission || person.rosterStatusKey === "mission" || person.rosterStatusKey === "do_not_contact");
}

function directoryStatusPills(name) {
  const person = directoryMinister(name);
  if (!person) return "";
  const pills = [];
  if (person.onMission || person.rosterStatusKey === "mission") pills.push(`<span class="pill mission">Mission</span>`);
  if (person.rosterStatusKey === "do_not_contact") pills.push(`<span class="pill do-not-contact">Do Not Contact</span>`);
  return pills.join("");
}

function directoryMissingCompanion(entry) {
  if (directoryCompanionNotRequired(entry.name)) return false;
  return !pairedCompanionName(entry.name);
}

function directorySharesHousehold(entry) {
  return (entry.record?.members || []).length > 1;
}

function directoryMissingHousehold(entry) {
  return !directorySharesHousehold(entry);
}

function directoryLastName(entry) {
  const name = String(entry?.name || "").trim();
  const comma = name.indexOf(",");
  return (comma === -1 ? name : name.slice(0, comma)).trim().toLowerCase();
}

function directoryEntryVisible(entry, needle) {
  if (directoryFilter === "companion" && !directoryMissingCompanion(entry)) return false;
  if (directoryFilter === "household" && !directoryMissingHousehold(entry)) return false;
  if (directoryFilter === "youth" && !directoryWantsYouth(entry.record, entry.member)) return false;
  if (!needle) return true;
  return directoryLastName(entry).includes(needle);
}

function directoryVisibleEntries() {
  const needle = search.trim().toLowerCase();
  return directoryEntries().filter((entry) => directoryEntryVisible(entry, needle));
}

function directoryGapCount(kind) {
  return directoryEntries().filter((entry) => (kind === "companion" ? directoryMissingCompanion(entry) : directoryMissingHousehold(entry))).length;
}

function directoryHouseholdOptions(selectedId, sharedOnly = false) {
  return (state?.directory || [])
    .filter((row) => !sharedOnly || (row.members || []).length > 1)
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" }))
    .map((row) => `<option value="${esc(row.id)}" ${row.id === selectedId ? "selected" : ""}>${esc(row.name)}</option>`)
    .join("");
}

function directoryListMarkup(rows) {
  if (!rows.length) {
    if (!(state?.directory || []).length) return `<p class="empty">The directory has not been loaded.</p>`;
    if (search.trim()) return `<p class="empty">No people match this search.</p>`;
    if (directoryFilter === "companion") return `<p class="empty">Everyone in the directory has a companion.</p>`;
    if (directoryFilter === "household") return `<p class="empty">Everyone in the directory belongs to a household.</p>`;
    if (directoryFilter === "youth") return `<p class="empty">No one is marked for a youth visit.</p>`;
    return `<p class="empty">No people are in the directory.</p>`;
  }
  return rows.map((entry) => {
    const open = directoryFocus?.directoryId === entry.directoryId && directoryFocus?.member === entry.member;
    const home = directorySharesHousehold(entry) ? `<small>${esc(entry.household)}</small>` : "";
    return `<div class="person" data-action="open-directory-person" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" aria-current="${open ? "true" : "false"}">
      <strong>${esc(entry.name)}</strong>
      ${directoryStatusPills(entry.name)}
      ${directoryWantsYouth(entry.record, entry.member) ? `<span class="pill youth-visit">Youth visit</span>` : ""}
      ${home}
    </div>`;
  }).join("");
}

function directoryPersonCard(entry) {
  const record = entry.record;
  const phone = String(record.phone || "").trim();
  const email = String(record.email || "").trim();
  const address = String(record.address || "").trim();
  const visitLine = directoryVisitLine(entry);
  const temporaryHouseholdLine = temporaryHouseholdLineFor(entry);
  const status = directoryStatusPills(entry.name);
  return `${cardBackButton()}<h2>${esc(entry.name)}</h2>
    ${status ? `<p class="status-row">${status}</p>` : ""}
    <form class="assign-row" data-form="directory-home" data-id="${esc(record.id)}" data-member="${esc(entry.member)}">
      <span>Household</span>
      <select name="household" aria-label="Household">${directoryHouseholdOptions(record.id)}</select>
    </form>
    <form class="contact-fields" data-form="directory-contact" data-id="${esc(record.id)}">
      <label class="wide">Address
        <textarea name="address" rows="2" aria-label="Address">${esc(address)}</textarea>
        <span class="contact-actions">${addressPill(address)}</span>
      </label>
      <div>
        <label>Phone <input name="phone" type="tel" autocomplete="off" inputmode="tel" value="${esc(formatPhone(phone))}" class="${phone ? "" : "is-missing"}" aria-label="Phone"></label>
        <span class="contact-actions">
          <a class="tiny" data-contact="call" href="${phone ? `tel:${esc(phone)}` : ""}" ${phone ? "" : "hidden"}>Call</a>
          <a class="tiny" data-contact="text" href="${textMessageHref(phone, entry.name) ? esc(textMessageHref(phone, entry.name)) : ""}" ${phone ? "" : "hidden"}>Text</a>
        </span>
      </div>
      <div>
        <label>Email <input name="email" type="email" autocomplete="off" inputmode="email" value="${esc(email)}" class="${email ? "" : "is-missing"}" aria-label="Email"></label>
        <span class="contact-actions">
          <a class="tiny" data-contact="mail" target="_blank" rel="noopener" href="${email ? esc(gmailHref(email, "")) : ""}" ${email ? "" : "hidden"}>Email</a>
        </span>
      </div>
    </form>
    ${directoryTemporaryYouth(entry)}
    ${standingMinistryBlock(entry)}
    <form class="assign-row temporary-pick" data-form="directory-temporary-schedule" data-id="${esc(record.id)}" data-member="${esc(entry.member)}">
      <span>Temporary household</span>
      <select name="visit" aria-label="Temporary household"><option value="">—</option>${youthRequestHouseholdOptions("", scheduledTemporaryHouseholds(entry).map((row) => row.familyDirectoryId))}</select>
      <input name="date" type="date" data-follow hidden aria-label="Visit date">
      <input name="time" type="time" data-follow hidden aria-label="Visit time">
      <button class="tiny primary" type="submit" data-follow hidden>Schedule</button>
    </form>
    <p class="muted">A temporary household is only for this visit. After it is checked off, it leaves the card. Consistent households and people stay.</p>
    ${youthRequestHouseholdOptions("") ? "" : `<p class="muted">No one has asked for a youth visit yet.</p>`}
    ${temporaryHouseholdLine}
    ${visitLine}
    ${directoryYouthSection(entry)}
    ${directoryManControl(entry)}
    <button type="button" class="ghost" data-action="remove-directory-member" data-id="${esc(record.id)}" data-member="${esc(entry.member)}">Remove member</button>`;
}

function temporaryYouthNames(entry) {
  const month = currentMonth();
  const names = [];
  for (const row of state?.temporaryVisits || []) {
    if (row.done || row.month !== month || row.adultDirectoryId !== entry.directoryId || row.adultMember !== entry.member) continue;
    const name = String(row.youthName || "").trim();
    if (name && !names.some((item) => item.toLowerCase() === name.toLowerCase())) names.push(name);
  }
  return names;
}

function directoryTemporaryYouth(entry) {
  const names = temporaryYouthNames(entry);
  const selected = names.length === 1 ? names[0] : "";
  const rows = names.map((name) => `<div class="companion-row"><span class="name-link">${esc(name)}</span><button type="button" class="tiny" data-action="remove-temporary-youth" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" data-name="${esc(name)}">Remove</button></div>`).join("");
  return `<form class="assign-row" data-form="temporary-youth" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}">
      <span>Temporary youth companion</span>
      <select name="youth" aria-label="Temporary youth companion">${youthCompanionOptions(selected)}</select>
    </form>
    ${rows ? `<div class="companion-saved"><span>Temporary youth companion</span>${rows}</div>` : ""}`;
}

function youthCompanionOptions(selected) {
  const rows = [];
  for (const person of [...youthMembers("priests"), ...youthMembers("teachers")]) {
    const name = nameKey(person);
    if (!name || rows.some((row) => row.name === name)) continue;
    rows.push({ name, office: person.group === "teachers" ? "Teacher" : "Priest" });
  }
  if (selected && !rows.some((row) => row.name === selected)) rows.push({ name: selected, office: "" });
  const options = [`<option value="">—</option>`];
  for (const row of rows) {
    const label = row.office ? `${row.name} · ${row.office}` : row.name;
    options.push(`<option value="${esc(row.name)}" ${row.name === selected ? "selected" : ""}>${esc(label)}</option>`);
  }
  return options.join("");
}

function youthNameOptions(selected) {
  const names = [];
  for (const person of [...youthMembers("priests"), ...youthMembers("teachers")]) {
    const name = nameKey(person);
    if (name && !names.includes(name)) names.push(name);
  }
  if (selected && !names.includes(selected)) names.push(selected);
  return ["", ...names].map((name) => `<option value="${esc(name)}" ${name === selected ? "selected" : ""}>${esc(name || "—")}</option>`).join("");
}

function youthRequestHouseholdOptions(selectedId = "", excludeIds = []) {
  const skip = new Set(excludeIds);
  return (state?.directory || [])
    .filter((row) => !skip.has(row.id))
    .filter((row) => (row.members || []).some((member) => directoryWantsYouth(row, member)) || (selectedId && row.id === selectedId))
    .slice()
    .sort((a, b) => String(a.name).localeCompare(String(b.name), "en", { sensitivity: "base" }))
    .map((row) => `<option value="${esc(row.id)}" ${row.id === selectedId ? "selected" : ""}>${esc(row.name)}</option>`)
    .join("");
}

function youthDayVisitLabel(visit) {
  const row = (state?.directory || []).find((item) => item.id === visit?.directoryId);
  return row?.name || visit?.label || "";
}

function directoryManListed(name) {
  return eldersPeople().some((person) => directoryNameMatches(nameKey(person), name) || directoryNameMatches(person.displayName, name));
}

function directoryManControl(entry) {
  const listed = directoryManListed(entry.name);
  return `<label class="youth-home">
      <input type="checkbox" data-directory-man="1" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}" ${listed ? "checked disabled" : ""}>
      Man
    </label>`;
}

function directoryYouthSection(entry) {
  const record = entry.record;
  const wanted = directoryWantsYouth(record, entry.member);
  const visit = (state?.people || []).find((person) => person.list === "youth" && person.directoryId === record.id);
  const open = visit ? `<button type="button" class="tiny" data-action="open-youth-assignment" data-id="${esc(visit.id)}">Assign companionship</button>` : "";
  return `<label class="youth-home">
      <input type="checkbox" data-youth-home="1" data-id="${esc(record.id)}" data-member="${esc(entry.member)}" ${wanted ? "checked" : ""}>
      Would like the youth to visit
    </label>
    ${open}`;
}

function directoryNameLinks(names, entry) {
  const hint = `data-directory="${esc(entry.directoryId)}" data-member="${esc(entry.member)}"`;
  return names.map((name) => `<button type="button" class="name-link" data-action="open-name" data-name="${esc(name)}" ${hint}>${esc(name)}</button>`).join("");
}

function directoryAddForm() {
  return `${cardBackButton()}<form class="stack" data-form="directory-add">
      <input class="person-name" name="name" required autocomplete="off" placeholder="Name" aria-label="Name">
      <label class="youth-home">
        <input type="checkbox" name="man">
        Man
      </label>
      <div class="assign-row">
        <span>Household</span>
        <select name="householdId" aria-label="Household">
          <option value="">New household</option>
          ${directoryHouseholdOptions("")}
        </select>
      </div>
      <div class="contact-fields">
        <label class="wide">Address
          <textarea name="address" rows="2" aria-label="Address"></textarea>
          <span class="contact-actions"><a class="tiny address-pill" href="#" target="_blank" rel="noopener noreferrer" hidden>Map</a></span>
        </label>
        <div>
          <label>Phone <input name="phone" type="tel" autocomplete="off" inputmode="tel" class="is-missing" aria-label="Phone"></label>
          <span class="contact-actions">
            <a class="tiny" data-contact="call" href="" hidden>Call</a>
            <a class="tiny" data-contact="text" href="" hidden>Text</a>
          </span>
        </div>
        <div>
          <label>Email <input name="email" type="email" autocomplete="off" inputmode="email" class="is-missing" aria-label="Email"></label>
          <span class="contact-actions">
            <a class="tiny" data-contact="mail" href="" hidden>Email</a>
          </span>
        </div>
      </div>
      <div class="assign-row">
        <span>Companion</span>
        <select name="companion" aria-label="Companion">${directoryOptions("")}</select>
      </div>
      <div class="assign-row">
        <span>Household to visit</span>
        <select name="visit" aria-label="Household to visit"><option value="">—</option>${directoryHouseholdOptions("")}</select>
      </div>
      <button class="primary" type="submit">Save member</button>
    </form>`;
}

function directoryDetail() {
  if (directoryAdding) return directoryAddForm();
  const entry = directoryFocusedEntry();
  if (!entry) return `<h2>Directory</h2><p class="empty">Choose a person.</p>`;
  return directoryPersonCard(entry);
}

function directorySummary() {
  const total = directoryEntries().length;
  const companionCount = directoryGapCount("companion");
  const householdCount = directoryGapCount("household");
  const youthCount = directoryEntries().filter((entry) => directoryWantsYouth(entry.record, entry.member)).length;
  const allPressed = directoryFilter === "all" && !search.trim();
  return `<div class="summary" aria-label="Directory filters">
    <button type="button" data-action="directory-filter" data-filter="all" aria-pressed="${allPressed}">All ${total}</button>
    <button type="button" data-action="directory-filter" data-filter="companion" aria-pressed="${directoryFilter === "companion"}">No companion ${companionCount}</button>
    <button type="button" data-action="directory-filter" data-filter="household" aria-pressed="${directoryFilter === "household"}">No household ${householdCount}</button>
    <button type="button" data-action="directory-filter" data-filter="youth" aria-pressed="${directoryFilter === "youth"}">Youth visit ${youthCount}</button>
  </div>`;
}

function directoryView() {
  const rows = directoryVisibleEntries();
  const noun = rows.length === 1 ? "person" : "people";
  const entry = directoryFocusedEntry();
  if (cardSolo && (entry || directoryAdding)) {
    return `${directorySummary()}<section class="layout layout-single"><div class="card" id="person-detail">${directoryDetail()}</div></section>`;
  }
  const showDetail = directoryAdding || Boolean(entry);
  return `<section class="layout${showDetail ? "" : " layout-single"}">
    <div class="card">
      <div class="row">
        <h2>Member directory</h2>
        <button type="button" class="ghost" data-action="directory-add">Add member</button>
      </div>
      ${directorySummary()}
      <p class="muted" id="directory-count">${rows.length} ${noun}</p>
      <input id="search" class="search" type="search" placeholder="Search by last name" value="${esc(search)}" aria-label="Search by last name">
      <div id="person-list" class="person-list directory-list">${directoryListMarkup(rows)}</div>
    </div>
    ${showDetail ? `<div class="card" id="person-detail">${directoryDetail()}</div>` : ""}
  </section>`;
}

function renderDirectoryList() {
  const list = document.querySelector("#person-list");
  if (!list) return;
  const rows = directoryVisibleEntries();
  list.innerHTML = directoryListMarkup(rows);
  const count = document.querySelector("#directory-count");
  if (count) count.textContent = `${rows.length} ${rows.length === 1 ? "person" : "people"}`;
}

function roleCard(person, kind, fallback = "") {
  const title = person ? nameKey(person) : fallback;
  if (!title) return "";
  const paired = hasCompanionPair(title) ? " has-companion" : "";
  const tone = `${kind === "Assignment" ? " role-assignment" : ""}${paired}`;
  const facts = kind === "Assignment" ? contactLines(person) : "";
  const logged = kind === "Assignment" ? `${assignmentCompanionMarkup(person)}${assignmentVisitMarkup(person, false)}` : "";
  const body = `<span class="role-kicker">${esc(kind)}</span><strong>${esc(title)}</strong>${companionPill(title)}${kind === "Priest" || kind === "Teacher" ? noCompanionPill(title) : ""}${facts}${logged}`;
  if (!person) return `<article class="role-card${tone}">${body}</article>`;
  const current = ` aria-current="${person.id === selectedPersonId}"`;
  if (kind === "Assignment") return `<div class="role-card${tone}" data-action="select-person" data-id="${esc(person.id)}"${current}>${body}</div>`;
  return `<button type="button" class="role-card${tone}" data-action="select-person" data-id="${esc(person.id)}"${current}>${body}</button>`;
}

function ministeringCards(quorum, membersOnly = false) {
  const rows = ministeringRows(quorum);
  if (!rows.length) return "";
  const roleFor = (person) => String(person?.priesthood || "").trim();
  if (membersOnly) {
    return `<div class="ministering-cards quorum-${quorum}">
      ${rows.map((row) => roleCard(row.person, roleFor(row.person))).join("")}
    </div>`;
  }
  return `<div class="ministering-cards quorum-${quorum}">
    ${rows.map((row) => {
      const companionName = ministeringCompanionValue(row.person, row.families);
      const companion = findPersonByName(companionName);
      return `<section class="ministering-set">
        ${roleCard(row.person, roleFor(row.person))}
        ${roleCard(companion, "Companion", companionName)}
        ${row.families.map((family) => roleCard(family, "Assignment")).join("")}
      </section>`;
    }).join("")}
  </div>`;
}

function youthVisibleLists() {
  if (youthList === "all") return YOUTH_LISTS;
  return YOUTH_LISTS.filter(([id]) => id === youthList);
}

function youthLeaders() {
  const entries = [];
  for (const quorum of ["priests", "teachers"]) {
    (state?.youthLeadership?.[quorum] || []).forEach((row, index) => {
      const name = String(row.name || "").trim();
      if (!name) return;
      entries.push({
        kind: "leader",
        name,
        role: String(row.role || "").trim(),
        phone: String(row.phone || "").trim(),
        section: row.section || "",
        quorum,
        index,
      });
    });
  }
  return entries;
}

function visibleLeaders() {
  const needle = search.trim().toLowerCase();
  return youthLeaders().filter((entry) => {
    if (!needle) return true;
    return `${entry.name} ${entry.role} ${entry.quorum}`.toLowerCase().includes(needle);
  });
}

function youthListSize(id, quorum) {
  if (id === "leaders") return youthLeaders().length;
  return youthMembers(quorum).length;
}

function youthVisibleEntries() {
  if (youthList === "companions") return companionEntries();
  if (youthList === "none") return [...youthWithoutCompanions("priests"), ...youthWithoutCompanions("teachers")];
  if (youthList === "all") {
    const seen = new Set();
    const rows = [];
    const add = (key, row) => {
      const name = key.trim().toLowerCase();
      if (!name || seen.has(name)) return;
      seen.add(name);
      rows.push(row);
    };
    for (const quorum of ["priests", "teachers"]) {
      for (const row of ministeringRows(quorum)) add(nameKey(row.person), row);
    }
    for (const leader of visibleLeaders()) add(leader.name, leader);
    return rows;
  }
  if (youthList === "leaders") return visibleLeaders();
  const quorum = youthList === "teachers-quorum" ? "teachers" : "priests";
  return ministeringRows(quorum);
}

function noneListMarkup() {
  const blocks = [
    ["priests", "Priests Quorum"],
    ["teachers", "Teachers Quorum"],
  ].map(([quorum, label]) => {
    const people = youthWithoutCompanions(quorum);
    if (!people.length) return "";
    return `<section class="youth-list-block">
      <h3>${esc(label)}</h3>
      <div class="ministering-cards quorum-${quorum}">
        ${people.map((person) => roleCard(person, String(person.priesthood || "").trim())).join("")}
      </div>
    </section>`;
  }).join("");
  if (blocks) return blocks;
  const message = search.trim() ? "No priests or teachers without a companion match this search." : "Every priest and teacher has a companion.";
  return `<p class="empty">${message}</p>`;
}

function leadersMarkup(grouped = true) {
  const rows = visibleLeaders();
  if (!rows.length) {
    if (!grouped) return "";
    const message = search.trim() ? "No leaders match this search." : "No leaders are named yet.";
    return `<p class="empty">${message}</p>`;
  }
  if (!grouped) return rows.map((entry) => youthEntryButton(entry, entry.quorum)).join("");
  return [["priests", "Priests Quorum"], ["teachers", "Teachers Quorum"]].map(([quorum, label]) => {
    const people = rows.filter((entry) => entry.quorum === quorum);
    if (!people.length) return "";
    return `<section class="youth-list-block">
      <h3>${esc(label)}</h3>
      ${people.map((entry) => youthEntryButton(entry, quorum)).join("")}
    </section>`;
  }).join("");
}

function youthListMarkup() {
  if (youthList === "none") return noneListMarkup();
  if (youthList === "leaders") return leadersMarkup();
  if (youthList === "companions") return companionListMarkup();
  const lists = youthVisibleLists();
  const single = lists.length === 1;
  return lists.map(([id, label, quorum]) => {
    const membersOnly = single && (id === "priests-quorum" || id === "teachers-quorum");
    const body = id === "leaders" ? leadersMarkup(false) : ministeringCards(quorum, membersOnly);
    if (!body) return "";
    return `<section class="youth-list-block">
      ${single ? "" : `<h3>${esc(label)}</h3>`}
      ${body}
    </section>`;
  }).join("");
}

function youthEntryButton(entry, quorum = "") {
  const tone = quorum === "priests" || quorum === "teachers" ? ` quorum-${quorum}` : "";
  if (entry.kind === "person") {
    const person = entry.person;
    return `<div class="person ${state.rosterMode ? person.rosterStatusKey : person.outreachStatus}${tone}${hasCompanionPair(nameKey(person)) ? " has-companion" : ""}" data-action="select-person" data-id="${esc(person.id)}" aria-current="${person.id === selectedPersonId}">
      ${outreachMarks(person) ? `<span class="card-marks">${outreachMarks(person)}</span>` : ""}
      <strong>${esc(personLabel(person))}</strong>
      ${companionPill(nameKey(person))}
      ${noCompanionPill(nameKey(person))}
      ${visitedMark(person)}
      ${state.rosterMode ? statusSelect(person) : `<span class="pill ${person.outreachStatus}">${esc(STATUS_LABELS[person.outreachStatus])}</span>`}
      <small>${state.rosterMode ? rosterLine(person) : esc(latestLine(person))}</small>
      ${ministeringLines(nameKey(person))}
    </div>`;
  }
  const place = entry.quorum === "teachers" ? "Teachers" : "Priests";
  const person = personBySpokenName(entry.name);
  const open = person ? ` data-action="open-leader" data-id="${esc(person.id)}" aria-current="${person.id === selectedPersonId ? "true" : "false"}"` : "";
  return `<div class="person leader-row${tone}${hasCompanionPair(entry.name) ? " has-companion" : ""}"${open}><strong>${esc(entry.name)}</strong>${companionPill(entry.name)}<small>${esc(entry.role)}${entry.role ? ` · ${place}` : place}</small>${ministeringLines(entry.name)}</div>`;
}

function ministeringLines(name) {
  const key = String(name || "").trim().toLowerCase();
  if (!key) return "";
  const visits = youthVisits().filter((person) => String(person.assigned?.[0] || "").trim().toLowerCase() === key);
  if (!visits.length) return "";
  const companions = [];
  for (const visit of visits) {
    for (const item of visit.assigned || []) {
      if (item.trim().toLowerCase() === key || companions.includes(item)) continue;
      companions.push(item);
    }
  }
  const companion = companions.length ? `<small>Companion ${esc(companions.join(" · "))}</small>` : "";
  const families = visits.map((person) => nameKey(person)).filter(Boolean);
  const assignments = families.length ? `<small>${esc(families.join(" · "))}</small>` : "";
  return `${companion}${assignments}`;
}

function youthRosterSummary() {
  const visits = youthVisits();
  const archivedCount = visits.filter((person) => personIsArchived(person)).length;
  const activeCount = visits.length - archivedCount;
  const listsOpen = showingYouthLists();
  const names = new Set();
  for (const person of [...youthMembers("priests"), ...youthMembers("teachers")]) names.add(nameKey(person).trim().toLowerCase());
  for (const leader of youthLeaders()) names.add(leader.name.trim().toLowerCase());
  const allCount = names.size;
  const listButtons = YOUTH_LISTS.map(([id, label, quorum]) => {
    const pressed = listsOpen && youthList === id;
    return `<button type="button" data-action="youth-list" data-list="${id}" aria-pressed="${pressed}">${esc(label)} <span class="pill-count">${youthListSize(id, quorum)}</span></button>`;
  }).join("");
  const allPressed = listsOpen && youthList === "all";
  const nonePressed = listsOpen && youthList === "none";
  const companionPressed = listsOpen && youthList === "companions";
  const noneCount = youthMembers().filter((person) => !hasCompanionPair(nameKey(person))).length;
  const assignmentPressed = showingAssignments();
  const visitPressed = youthList === "visits" && !archiveOpen && !viewAll && !assigneeFilter && !dayFilter && statusFilter === "all";
  const scheduledPressed = showingScheduled() && !archiveOpen;
  const archiveCount = youthList === "scheduled" ? scheduledArchiveCount() : archivedCount;
  const youthPill = (label, count, attrs) => `<button type="button" ${attrs}>${esc(label)} <span class="pill-count">${count}</span></button>`;
  return `<div class="summary youth-pills" aria-label="Youth lists">
    ${youthPill("All", allCount, `data-action="view-all" aria-pressed="${allPressed}"`)}
    ${listButtons}
    ${youthPill("Companion", companionGroups().length, `data-action="youth-list" data-list="companions" aria-pressed="${companionPressed}"`)}
    ${youthPill("None", noneCount, `data-action="youth-list" data-list="none" aria-pressed="${nonePressed}"`)}
    ${youthPill("Scheduled", scheduledCount(), `data-action="youth-list" data-list="scheduled" aria-pressed="${scheduledPressed}"`)}
    ${youthPill("Assignments", activeCount, `data-action="youth-list" data-list="assignments" aria-pressed="${assignmentPressed}"`)}
    ${youthPill("To Visit", activeCount, `data-action="show-people" data-list="to-visit" aria-pressed="${visitPressed}"`)}
    ${youthPill("Archive", archiveCount, `class="archive-toggle" data-action="archive" aria-pressed="${archiveOpen}"`)}
  </div>`;
}

function personButtons(people = filteredPeople()) {
  const loaded = page === "youth" ? youthVisits() : eldersPeople();
  if (!loaded.length) {
    const days = dayFilter ? `${notifyDayMarkup(dayFilter)}${temporaryDayMarkup(dayFilter)}` : "";
    if (page === "youth" && dayFilter && !search.trim()) return `${youthHelpCards(youthHelpForDay(dayFilter))}${days}`;
    if (days) return days;
    if (page === "youth") return "";
    return `<p class="empty">No one is loaded yet. The outreach spreadsheet is not readable from here, so this list starts empty. Import a CSV or add a person. No sample members are included.</p>`;
  }
  if (!people.length) {
    const days = dayFilter ? `${notifyDayMarkup(dayFilter)}${temporaryDayMarkup(dayFilter)}` : "";
    if (page === "youth" && dayFilter && !search.trim()) return `${youthHelpCards(youthHelpForDay(dayFilter))}${days}`;
    if (dayFilter && statusFilter === "all" && !search.trim()) return days;
    if (archiveOpen && statusFilter === "all" && !search.trim()) return `<p class="empty">No one is in the archive.</p>`;
    const label = statusFilter === "all" ? "this search" : STATUS_LABELS[statusFilter];
    return `<p class="empty">No one is in ${esc(label)}.${archiveOpen ? "" : " Choose Everyone to see the full roster."}</p>`;
  }
  return people.map((person) => {
    const youthVisit = person.list === "youth";
    const confirmVisit = youthVisit && state.rosterMode && person.rosterStatusKey === "scheduled";
    const statusControl = state.rosterMode
      ? (confirmVisit ? `<span class="status-line">${statusSelect(person)}${visitCheck(person)}</span>` : statusSelect(person))
      : `<span class="pill ${person.outreachStatus}">${esc(STATUS_LABELS[person.outreachStatus])}</span>`;
    return `<div class="person ${state.rosterMode ? person.rosterStatusKey : person.outreachStatus}${youthVisit ? " to-visit" : ""}${hasCompanionPair(nameKey(person)) ? " has-companion" : ""}" data-action="select-person" data-id="${esc(person.id)}" aria-current="${person.id === selectedPersonId}">
      ${outreachMarks(person) ? `<span class="card-marks">${outreachMarks(person)}</span>` : ""}
      <strong>${esc(personLabel(person))}</strong>
      ${companionPill(nameKey(person))}
      ${confirmVisit ? "" : visitedMark(person)}
      ${statusControl}
      ${missionPill(person)}
      ${youthVisit ? contactLines(person) : ""}
      <small>${state.rosterMode ? rosterLine(person) : esc(latestLine(person))}</small>
      ${temporaryDutyLines(person)}
    </div>`;
  }).join("") + (dayFilter ? notifyDayMarkup(dayFilter) : "") + (page === "youth" && dayFilter ? youthHelpCards(youthHelpForDay(dayFilter)) : "") + (dayFilter ? temporaryDayMarkup(dayFilter) : "");
}

function youthHelpCards(rows) {
  return rows.map((entry) => {
    const names = (entry.youth || []).filter(Boolean);
    const houses = (entry.visits || []).map((visit) => youthDayVisitLabel(visit)).filter(Boolean);
    const withWhom = names.length ? names.join(" · ") : "Choose a youth";
    const house = houses.length ? houses.join(" · ") : "Choose a house";
    return `<div class="person with-youth" data-action="open-directory-person" data-id="${esc(entry.directoryId)}" data-member="${esc(entry.member)}">
      <span class="role-kicker">With youth</span>
      <strong>${esc(entry.name)}</strong>
      <small>${esc(formatDate(entry.date))} · ${esc(withWhom)} · ${esc(house)}</small>
    </div>`;
  }).join("");
}

const ACTIVE_CHOICES = [
  ["", "No status"],
  ["Reach Out", "Reach Out"],
  ["Re-Schedule", "Re-Schedule"],
  ["Scheduled", "Scheduled"],
  ["Drive by", "Drive by"],
];

const ARCHIVE_CHOICES = [
  ["Moved", "Moved"],
  ["Mission", "Mission"],
  ["Do Not Contact", "Do Not Contact"],
  ["Not Interested", "Not Interested"],
  ["No Contact Info", "No Contact Info"],
  ["No Response", "No Response"],
  ["Declined", "Declined"],
  ["Visited", "Visited"],
];

function statusSelect(person) {
  const current = person.rosterStatus || "";
  const option = ([value, label]) => `<option value="${esc(value)}" ${value === current ? "selected" : ""}>${esc(label)}</option>`;
  return `<select class="status-pill ${person.rosterStatusKey}" data-person-id="${esc(person.id)}" aria-label="Status for ${esc(personLabel(person))}">
    ${ACTIVE_CHOICES.map(option).join("")}
    <optgroup label="Archive">${ARCHIVE_CHOICES.map(option).join("")}</optgroup>
  </select>`;
}

function archiveControl(person) {
  const open = archiveChoicesFor === person.id;
  const archived = personIsArchived(person);
  return `<span class="archive-control">
    <button type="button" class="tiny archive-card${archived ? " is-archived" : ""}" data-action="toggle-archive" aria-expanded="${open}" aria-pressed="${archived}">Archive</button>
    ${open ? `<span class="archive-choices">${ARCHIVE_CHOICES.map(([value, label]) => `<button type="button" class="tiny status-choice ${rosterKey(value)}" data-action="set-status" data-person-id="${esc(person.id)}" data-status="${esc(value)}" aria-pressed="${value === "Mission" ? Boolean(person.onMission) : currentStatus(person) === value}">${esc(label)}</button>`).join("")}</span>` : ""}
  </span>`;
}

function currentStatus(person) {
  return person.rosterStatus || "";
}

function missionPill(person) {
  if (!person?.onMission || person.rosterStatusKey === "mission") return "";
  return `<span class="pill mission">Mission</span>`;
}

function rosterKey(label) {
  return ARCHIVE_STATUS_ORDER.find((key) => STATUS_LABELS[key] === label) || "none";
}

function hasBeenVisited(person) {
  if (state.rosterMode) return person.rosterStatusKey === "visited" || person.rosterStatusKey === "reschedule_visited";
  return person.outreachStatus === "completed";
}

function needsVisitCheck(person) {
  return state.rosterMode && (person.rosterStatusKey === "scheduled" || person.rosterStatusKey === "driveby");
}

function visitedMark(person) {
  if (hasBeenVisited(person)) return `<span class="visited-check" aria-label="Visited">✓</span>`;
  if (needsVisitCheck(person)) return visitCheck(person);
  return "";
}

function outreachMarks(person) {
  const attempts = (state.outreachAttempts || []).filter((attempt) => attempt.personId === person.id);
  const texts = attempts.filter((attempt) => attempt.channel === "text").length;
  const calls = attempts.filter((attempt) => attempt.channel === "phone").length;
  const emails = attempts.filter((attempt) => attempt.channel === "email").length;
  const inPerson = attempts.filter((attempt) => attempt.channel === "in_person").length;
  const drives = attempts.filter((attempt) => attempt.channel === "driveby").length;
  return [
    texts ? touchMark("text", texts, `${texts} ${texts === 1 ? "text" : "texts"}`, textIcon()) : "",
    calls ? touchMark("phone", calls, `${calls} ${calls === 1 ? "call" : "calls"}`, phoneIcon()) : "",
    emails ? touchMark("email", emails, `${emails} ${emails === 1 ? "email" : "emails"}`, emailIcon()) : "",
    inPerson ? touchMark("in-person", inPerson, `${inPerson} in-person ${inPerson === 1 ? "reach out" : "reach outs"}`, inPersonIcon()) : "",
    drives ? touchMark("drive", drives, drives === 1 ? "Drove by" : `${drives} drive-bys`, drivebyIcon()) : "",
  ].join("");
}

function touchMark(kind, count, label, icon) {
  const number = kind === "drive" ? "" : `<span>${count}</span>`;
  return `<span class="touch-mark ${kind}" title="${esc(label)}" aria-label="${esc(label)}">${icon}${number}</span>`;
}

function textIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 6.5h14v9H8.5L5 18.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function inPersonIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><circle cx="12" cy="7.4" r="2.3" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M7.4 18.6c.7-3 2.5-4.5 4.6-4.5s3.9 1.5 4.6 4.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/></svg>`;
}

function phoneIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8.2 5.2h2l1 2.8-1.5 1a11 11 0 0 0 5.3 5.3l1-1.5 2.8 1v2a1.8 1.8 0 0 1-2 1.8A13.2 13.2 0 0 1 6.4 7.2a1.8 1.8 0 0 1 1.8-2Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function emailIcon() {
  return `<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="4.2" y="6.2" width="15.6" height="11.6" rx="1.6" fill="none" stroke="currentColor" stroke-width="1.8"/><path d="M5 7.4 12 12.6 19 7.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function visitCheck(person) {
  const label = person?.rosterStatusKey === "driveby" ? "Mark this drive by visited" : "Confirm visit";
  return `<button type="button" class="mark-visited" data-action="mark-visited" data-person-id="${esc(person.id)}" aria-label="${label}">✓</button>`;
}

function temporaryVisitsForPerson(person) {
  const name = nameKey(person);
  return (state?.temporaryVisits || []).filter((row) => !row.done && row.familyName && directoryNameMatches(row.adultName, name));
}

function temporaryDutyLines(person) {
  return temporaryVisitsForPerson(person).map((row) => `<small>${esc([row.youthName, row.familyName, row.meeting].filter(Boolean).join(" · "))}${visitConflicts(row) ? " · Conflict" : ""}</small>`).join("");
}

function temporaryDutyBlock(person) {
  const rows = temporaryVisitsForPerson(person);
  if (!rows.length) return "";
  return `<h3>With youth</h3><p class="muted">This temporary visit leaves the card after it is checked off.</p>${rows.map((row) => `<div class="scheduled-stop">
    <p class="plan-line"><strong>${esc(row.familyName)}</strong> ${esc(row.meeting || "")}${row.youthName ? ` with ${esc(row.youthName)}` : ""}${visitConflicts(row) ? " · Conflict" : ""}</p>
    ${row.notified ? `<p class="notified">Notified</p>` : ""}
    ${row.meetingDate ? `<button type="button" class="mark-visited" data-action="complete-temporary" data-id="${esc(row.id)}" aria-label="Confirm visit">✓</button>` : ""}
  </div>`).join("")}`;
}

function rosterLine(person) {
  const bits = [];
  if (person.priesthood) bits.push(esc(person.priesthood));
  const household = String(person.household || "").split("\n").map((line) => line.trim()).filter(Boolean)[0];
  if (household && person.list !== "youth" && !isYouthMember(person)) bits.push(esc(household));
  if (visitAlreadyDone(person)) bits.push("Visited");
  else if (person.reachOutDate) bits.push(`Reach out ${esc(person.reachOutDate)}`);
  else if (person.appointment) bits.push(`Appt ${esc(person.appointment)}${placeMark(person.appointmentPlace)}`);
  if (person.list === "youth" && person.assigned?.length) bits.push(esc(person.assigned.join(" · ")));
  if (person.visitYearReset && person.lastVisited) bits.push(`Year reset · ${esc(ministeringVisitSentence(person))}`);
  else if (person.lastVisited && person.list !== "youth" && !isYouthMember(person)) bits.push(esc(ministeringVisitSentence(person)));
  const touch = lastTouch(person);
  if (touch && !visitAlreadyDone(person)) bits.push(esc(touch));
  return bits.join(" · ") || esc(person.sheetName || "");
}

function personMatchesFilters(person) {
  if (viewAll) {
    if (state.rosterMode && officeFilter !== "all" && person.priesthood !== officeFilter) return false;
    return true;
  }
  if (state.rosterMode && !dayFilter && personIsArchived(person) !== archiveOpen) return false;
  if (statusFilter !== "all") {
    if (state.rosterMode && statusFilter === "mission") {
      if (!(person.onMission || person.rosterStatusKey === "mission")) return false;
    } else {
      const key = state.rosterMode ? person.rosterStatusKey || "none" : person.outreachStatus;
      if (key !== statusFilter) return false;
    }
  }
  if (state.rosterMode && officeFilter !== "all" && person.priesthood !== officeFilter) return false;
  if (assigneeFilter && !(person.assigned || []).includes(assigneeFilter)) return false;
  return true;
}

function queryVariants(value) {
  const raw = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!raw) return [];
  const keys = [raw];
  const comma = raw.indexOf(",");
  if (comma !== -1) {
    const flipped = `${raw.slice(comma + 1)} ${raw.slice(0, comma)}`.replace(/\s+/g, " ").trim();
    if (flipped) keys.push(flipped);
  }
  return keys;
}

function textHit(value, needles) {
  const text = String(value || "").trim().toLowerCase().replace(/\s+/g, " ");
  if (!text) return false;
  const forms = [text];
  const comma = text.indexOf(",");
  if (comma !== -1) {
    const flipped = `${text.slice(comma + 1)} ${text.slice(0, comma)}`.replace(/\s+/g, " ").trim();
    if (flipped) forms.push(flipped);
  }
  return needles.some((needle) => forms.some((form) => form.includes(needle)));
}

function personSearchHit(person, needle) {
  const needles = queryVariants(needle);
  if (!needles.length) return true;
  return [person.displayName, person.sheetName, person.household, nameKey(person)].some((value) => textHit(value, needles));
}

function filteredPeople() {
  const needle = search.trim();
  const dayIds = viewAll || !dayFilter ? null : new Set(state.calendarMarks?.[dayFilter]?.people || []);
  const source = page === "youth" && dayFilter ? [...youthMembers(), ...youthVisits()] : pagePeople();
  return source
    .filter((person) => !dayIds || dayIds.has(person.id))
    .filter((person) => {
      if (!needle) return personMatchesFilters(person);
      if (!personSearchHit(person, needle)) return false;
      if (state.rosterMode && officeFilter !== "all" && person.priesthood !== officeFilter) return false;
      if (assigneeFilter && !(person.assigned || []).includes(assigneeFilter)) return false;
      return true;
    })
    .slice()
    .sort((a, b) => {
      if (state.rosterMode && orderingScheduledAppointments()) {
        return compareAppointments(a.appointment, b.appointment) || nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" });
      }
      if (state.rosterMode) return nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" });
      return STATUS_ORDER.indexOf(a.outreachStatus) - STATUS_ORDER.indexOf(b.outreachStatus) || String(a.displayName).localeCompare(String(b.displayName));
    });
}

function orderingScheduledAppointments() {
  return page === "elders" && statusFilter === "scheduled" && !archiveOpen && !viewAll;
}

function nameKey(person) {
  return String((state.rosterMode && person.sheetName) || person.displayName || "");
}

function personNameField(person) {
  return `<input class="person-name" name="name" value="${esc(nameKey(person))}" aria-label="Name" autocomplete="off">`;
}

function personLabel(person) {
  const name = nameKey(person);
  const duplicates = state.people.filter((item) => nameKey(item) === name).length > 1;
  return duplicates && person.household ? `${name} (${person.household})` : name;
}

function latestLine(person) {
  if (person.nextVisit) return person.nextVisit;
  const visit = person.visits.find((item) => item.status === "scheduled");
  if (visit) return `${formatDate(visit.date)} · ${visit.slotLabel}`;
  if (!person.latestAttempt) return "No outreach logged";
  const attempt = person.latestAttempt;
  return `${CHANNEL_LABELS[attempt.channel] || attempt.channel} · ${formatDate(attempt.date)} · ${STATUS_LABELS[attempt.status] || attempt.status}`;
}

function personDetail() {
  const person = selectedPerson();
  if (!person) {
    if (state.rosterMode) return `<h2>Brothers</h2><p class="empty">Choose a name. Status, priesthood, appointment, and each text or drive-by show here. Phone numbers and email addresses stay hidden until you turn on contact details.</p>`;
    return `<h2>Outreach record</h2><p class="empty">Select a person to see contact history, log a reply, and schedule a visit. Phone numbers and email addresses stay hidden until you turn on contact details.</p>`;
  }
  if (state.rosterMode) return rosterDetail(person);
  return `${cardBackButton()}${personNameField(person)}
    ${householdLine(person)}
    <p><span class="pill ${person.outreachStatus}">${STATUS_LABELS[person.outreachStatus]}</span></p>
    ${stepper(person)}
    <p>${esc(statusSentence(person))}</p>
    <div class="actions">${personActions(person)}</div>
    ${detailForm === "outreach" ? outreachForm() : ""}
    ${detailForm === "schedule" ? scheduleForm(person) : ""}
    ${contactBlock(person)}
    <h3>Outreach</h3>
    ${attemptList(person)}
    <h3>Comments${person.commentCount ? ` <span class="muted">${person.commentCount}</span>` : ""}</h3>
    ${commentList("person", person.id)}
    ${commentForm("person", person.id)}`;
}

function meetingParts(value) {
  return appointmentParts(value);
}

function youthMemberDetail(person) {
  const families = ministeringForYouth(nameKey(person)).families;
  const companion = ministeringCompanionValue(person, families);
  const meeting = person.sheetColumns?.["Meeting Date"] || "";
  const responded = families.filter((family) => family.sheetColumns?.Response === "Responded").length;
  const companionLink = companion ? `<button type="button" class="name-link" data-action="open-name" data-name="${esc(companion)}" data-person="${esc(person.id)}">${esc(companion)}</button>` : "the companion";
  return `${cardBackButton()}${personNameField(person)}
    ${specialNotes(person)}
    ${householdLine(person)}
    ${contactFields(person, false, true)}
    ${factsForm(person)}
    <form class="companion-row" data-form="youth-companion">
      <label>Companion <select name="companion" aria-label="Companion">${ministeringBrotherOptions(companion)}</select></label>
    </form>
    <h3>Youth ministry meeting</h3>
    <p class="muted">Meet with ${companionLink} to see which assignments respond, then give a date and time to visit.</p>
    ${meeting ? `<p class="plan-line"><strong>Meeting</strong> ${esc(meeting)}${companion ? ` with ${companionLink}` : ""}</p>` : ""}
    <form class="appointment-row" data-form="youth-meeting">
      <input name="date" type="date" aria-label="Meeting date" required value="${esc(meetingParts(meeting).date)}">
      <input name="time" type="time" aria-label="Meeting time" required value="${esc(meetingParts(meeting).time)}">
      <button class="tiny primary" type="submit">Schedule meeting</button>
    </form>
    <h3>Assignments</h3>
    <p class="muted">${responded} of ${families.length} responded</p>
    ${assignmentScheduleList(families)}
    ${leaderOutingBlock(person)}
    <h3>Outreach</h3>
    ${attemptList(person)}
    <h3>Comments${person.commentCount ? ` <span class="muted">${person.commentCount}</span>` : ""}</h3>
    ${commentList("person", person.id)}
    ${commentForm("person", person.id)}`;
}

function clientToday() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function loggedVisitIso(person) {
  if (person?.lastVisitedOn) return person.lastVisitedOn;
  const raw = String(person?.sheetColumns?.["Visited On"] || "").trim();
  if (/^\d{4}-\d{2}-\d{2}$/.test(raw)) return raw;
  const match = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  if (!match) return "";
  return `${match[3]}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

function quarterKey(iso) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso || "")) return "";
  const month = Number(iso.slice(5, 7));
  return `${iso.slice(0, 4)}-${Math.floor((month - 1) / 3) + 1}`;
}

function assignmentVisitCopy(person) {
  const iso = loggedVisitIso(person);
  if (!iso) return { text: "No visit logged this quarter", tone: "due" };
  const [year, month, day] = iso.split("-");
  const label = person?.lastVisited || `${Number(month)}/${Number(day)}/${year}`;
  if (quarterKey(iso) === quarterKey(clientToday())) return { text: `Last visited ${label} · this quarter`, tone: "current" };
  return { text: `Last visited ${label}`, tone: "earlier" };
}

function assignmentVisitMarkup(person, withCheck = true) {
  if (!person || person.list !== "youth") return "";
  const note = assignmentVisitCopy(person);
  const check = withCheck
    ? `<button type="button" class="mark-visited" data-action="log-assignment-visit" data-id="${esc(person.id)}" aria-label="Log this visit">✓</button>`
    : "";
  return `<div class="last-visit-row ${note.tone}"><p><strong>${esc(note.text)}</strong></p>${check}</div>`;
}

function ministeringVisitor(person) {
  return String(person?.sheetColumns?.["Visited By"] || "").trim();
}

function ministeringVisitSentence(person) {
  const who = ministeringVisitor(person);
  if (who) return `${who} visited ${person.lastVisited}`;
  return `Last visited ${person.lastVisited}`;
}

function ministeringVisitNote(person) {
  if (!person || isYouthVisit(person) || isYouthMember(person) || !person.lastVisited) return "";
  const sentence = ministeringVisitSentence(person);
  if (person.visitYearReset) {
    return `<p class="last-visit reset"><strong>${esc(sentence)}. This year has reset.</strong></p>`;
  }
  return `<p class="last-visit visit-tag"><strong>${esc(sentence)}</strong></p>`;
}

function standingCompanionName(family) {
  return String(family?.assigned?.[1] || "").trim();
}

function temporaryCompanionName(family) {
  return String(family?.sheetColumns?.["Temporary Companion"] || "").trim();
}

function assignmentCompanionMarkup(person) {
  if (!person || person.list !== "youth") return "";
  const standing = standingCompanionName(person);
  const temporary = temporaryCompanionName(person);
  return `${standing ? `<small class="standing-companion">Companion ${esc(standing)}</small>` : ""}${temporary ? `<small class="temporary-companion">Temporary companion ${esc(temporary)} · this visit only</small>` : ""}`;
}

function companionScheduleNote(family) {
  const standing = standingCompanionName(family);
  const temporary = temporaryCompanionName(family);
  const standingLine = `<p class="standing-companion"><strong>Companion</strong> ${esc(standing || "None")}</p>`;
  const temporaryLine = temporary ? `<p class="temporary-companion"><strong>Temporary companion</strong> ${esc(temporary)} · this visit only</p>` : "";
  return standingLine + temporaryLine;
}

function temporaryCompanionChoices(selected) {
  const names = [];
  const add = (name) => {
    const text = String(name || "").trim();
    if (!text || names.some((item) => directoryNameMatches(item, text))) return;
    names.push(text);
  };
  for (const name of youthVisitorNames()) add(name);
  for (const group of companionGroups()) add(group.name);
  add(selected);
  names.sort((a, b) => a.localeCompare(b, "en", { sensitivity: "base" }));
  const option = (name) => `<option value="${esc(name)}" ${directoryNameMatches(name, selected) ? "selected" : ""}>${esc(name)}</option>`;
  return `<select name="temporaryCompanion" aria-label="Temporary companion for this visit">
    <option value="" ${selected ? "" : "selected"}>Standing companion</option>
    ${names.map(option).join("")}
  </select>`;
}

function standingCompanionships() {
  const rows = [];
  for (const quorum of ["priests", "teachers"]) {
    for (const person of youthMembers(quorum)) {
      const families = ministeringForYouth(nameKey(person)).families;
      const companion = ministeringCompanionValue(person, families);
      if (!companion) continue;
      rows.push({
        companion,
        youth: nameKey(person),
        quorum,
        families: families.map((family) => nameKey(family)).filter(Boolean),
      });
    }
  }
  return rows;
}

function companionGroups() {
  const groups = [];
  for (const row of standingCompanionships()) {
    const key = row.companion.trim().toLowerCase();
    let group = groups.find((item) => item.name.trim().toLowerCase() === key);
    if (!group) {
      group = { name: row.companion, pairs: [] };
      groups.push(group);
    }
    group.pairs.push(row);
  }
  return groups.sort((a, b) => a.name.localeCompare(b.name, "en", { sensitivity: "base" }));
}

function companionEntries() {
  const needle = search.trim().toLowerCase();
  return companionGroups().filter((group) => {
    if (!needle) return true;
    const haystack = [group.name, ...group.pairs.flatMap((pair) => [pair.youth, ...pair.families])].join(" ").toLowerCase();
    return haystack.includes(needle);
  });
}

function companionListMarkup() {
  const groups = companionEntries();
  if (!groups.length) {
    const message = search.trim() ? "No companions match this search." : "No companions are assigned yet.";
    return `<p class="empty">${message}</p>`;
  }
  return `<div class="ministering-cards">${groups.map((group) => {
    const pairs = group.pairs.map((pair) => `<small>with ${esc(pair.youth)}</small><small>${esc(pair.families.join(" · ") || "No families yet")}</small>`).join("");
    const open = directoryNameMatches(group.name, selectedCompanionName);
    return `<button type="button" class="role-card companion-pill" data-action="open-companion" data-name="${esc(group.name)}" aria-pressed="${open}" aria-current="${open}"><span class="role-kicker">Companion</span><strong>${esc(group.name)}</strong>${pairs}</button>`;
  }).join("")}</div>`;
}

function companionDetail() {
  const group = companionGroups().find((item) => directoryNameMatches(item.name, selectedCompanionName));
  if (!group) return `<h2>Companion</h2><p class="empty">Choose a companion.</p>`;
  const blocks = group.pairs.map((pair) => {
    const youth = youthMembers().find((person) => directoryNameMatches(nameKey(person), pair.youth));
    const families = youth ? ministeringForYouth(nameKey(youth)).families : [];
    return `<section class="companion-schedule"><h3>with ${esc(pair.youth)}</h3>${assignmentScheduleList(families) || `<p class="empty">No families yet.</p>`}</section>`;
  }).join("");
  const person = personBySpokenName(group.name);
  return `${cardBackButton()}<p class="muted">Companion</p><h2>${esc(group.name)}</h2>
    ${blocks}
    ${person ? leaderOutingBlock(person) : ""}`;
}

function assignmentScheduleList(families) {
  if (!families.length) return "";
  return `<div class="assignment-schedule-list">
    ${families.map((family) => youthAssignmentVisit(family)).join("")}
    <div class="schedule-once"><button type="button" class="tiny primary" data-action="schedule-assignments">Schedule</button></div>
  </div>`;
}

function youthAssignmentVisit(family) {
  const responded = family.sheetColumns?.Response === "Responded";
  const visit = family.sheetColumns?.["Visit Date"] || "";
  const parts = meetingParts(visit);
  return `<div class="assignment-visit${responded ? " is-responded" : ""}">
    <div class="assignment-line">
      <input data-assignment-id="${esc(family.id)}" value="${esc(nameKey(family))}" aria-label="Assignment">
      <button type="button" class="mark-visited" data-action="log-assignment-visit" data-id="${esc(family.id)}" aria-label="Log this visit">✓</button>
    </div>
    <div class="appointment-row" data-assignment-schedule="${esc(family.id)}">
      <input name="date" type="date" aria-label="Visit date" value="${esc(parts.date)}">
      <input name="time" type="time" aria-label="Visit time" value="${esc(parts.time)}">
      <label class="responded"><input type="checkbox" data-response-id="${esc(family.id)}" ${responded ? "checked" : ""}> Responded</label>
      <button type="button" class="text-button" data-action="clear-assignment" data-id="${esc(family.id)}">Remove</button>
    </div>
    ${visit && family.sheetColumns?.["Visit Notified"] === "Yes" ? `<p class="notified">Notified</p>` : ""}
  </div>`;
}

function assignmentDetail(person) {
  const confirm = person.rosterStatusKey === "scheduled" ? visitCheck(person) : "";
  return `${cardBackButton()}${personNameField(person)}
    <p class="muted">Assignment</p>
    ${companionScheduleNote(person)}
    ${assignmentVisitMarkup(person)}
    <p class="status-row">${statusSelect(person)}${confirm}${missionPill(person)}</p>
    ${contactFields(person, true)}
    ${assignmentFields(person)}
    <h3>Outreach</h3>
    ${attemptList(person)}
    <h3>Comments${person.commentCount ? ` <span class="muted">${person.commentCount}</span>` : ""}</h3>
    ${commentList("person", person.id)}
    ${commentForm("person", person.id)}`;
}

function rosterDetail(person) {
  if (isYouthMember(person)) return youthMemberDetail(person);
  if (isYouthVisit(person)) return assignmentDetail(person);
  const ministry = ministerDirectoryEntry(person);
  const personSegment = `${personNameField(person)}
    ${personHouseholdField(person)}
    ${contactFields(person, false, true)}
    ${factsForm(person)}
    ${specialNotes(person)}`;
  const consistentSegment = ministry ? standingMinistryBlock(ministry) : companionLine(person);
  const presidencySegment = `<p class="status-row">${statusSelect(person)}${archiveControl(person)}${missionPill(person)}${needsVisitCheck(person) ? visitCheck(person) : ""}</p>
    ${ministeringVisitNote(person)}
    ${planLine(person)}
    ${temporaryDutyBlock(person)}
    ${assignmentFields(person)}
    ${planForm(person)}
    <h3>Outreach</h3>
    ${attemptList(person)}
    <h3>Comments${person.commentCount ? ` <span class="muted">${person.commentCount}</span>` : ""}</h3>
    ${commentList("person", person.id)}
    ${commentForm("person", person.id)}`;
  const temporarySegment = `${ministerOutingForm(person)}${ministerOutingRows(person)}${leaderOutingBlock(person, { heading: false })}`;
  return `${cardBackButton()}
    ${cardSegment("Person", personSegment)}
    ${cardSegment("Consistent visits", consistentSegment)}
    ${cardSegment("Presidency visit", presidencySegment)}
    ${cardSegment("Temporary visit", temporarySegment)}`;
}

function churchIcon() {
  return `<svg class="place-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.5v3.2M9.8 5.7h4.4" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"/><path d="M4.5 20.5V11L12 6.2 19.5 11v9.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><path d="M10 20.5v-5.2h4v5.2" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function homeIcon() {
  return `<svg class="place-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M3.5 11.2 12 4.2l8.5 7V20.5h-6.2v-5.4H9.7v5.4H3.5Z" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/></svg>`;
}

function drivebyIcon() {
  return `<svg class="place-icon" viewBox="0 0 24 24" aria-hidden="true"><path d="M4 15.5h16M6.2 15.5 7.6 11.3h8.8L17.8 15.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round"/><circle cx="7.5" cy="16.4" r="1.3" fill="currentColor"/><circle cx="16.5" cy="16.4" r="1.3" fill="currentColor"/></svg>`;
}

function placeIcon(place) {
  if (place === "Church") return churchIcon();
  if (place === "Home") return homeIcon();
  if (place === "Driveby") return drivebyIcon();
  return "";
}

function placeMark(place) {
  const icon = placeIcon(place);
  if (!icon) return "";
  return `<span class="place-mark">${icon}${esc(place)}</span>`;
}

function placeChoice(place, hidden = false) {
  const option = (value, label, icon) => `<label class="place-option">
    <input type="radio" name="place" value="${value}" ${place === label ? "checked" : ""}>
    ${icon}${label}
  </label>`;
  return `<span class="place-choices" ${hidden ? "hidden" : ""}>${option("church", "Church", churchIcon())}${option("home", "Home", homeIcon())}${option("driveby", "Drive by", drivebyIcon())}</span>`;
}

function visitAlreadyDone(person) {
  return person?.rosterStatusKey === "visited" || person?.rosterStatusKey === "reschedule_visited";
}

function planLine(person) {
  const key = person.rosterStatusKey;
  const where = placeMark(person.appointmentPlace);
  const told = person.sheetColumns?.["Apt Notified"] === "Yes" ? `<p class="notified">Notified</p>` : "";
  if (visitAlreadyDone(person)) return person.reachOutDate ? `<p><strong>Reach out</strong> ${esc(person.reachOutDate)}</p>` : "";
  if (key === "reach_out" && person.reachOutDate) return `<p><strong>Reach out</strong> ${esc(person.reachOutDate)}</p>`;
  if (key === "scheduled" && person.appointment) return `<p class="plan-line"><strong>Scheduled Appt</strong> ${esc(person.appointment)}${where}</p>${told}`;
  if (key === "reschedule" && person.appointment) return `<p class="plan-line"><strong>Re-Schedule</strong> ${esc(person.appointment)}${where}</p>${told}`;
  if (key === "driveby" && person.appointment) return `<p class="plan-line"><strong>Drive by</strong> ${esc(person.appointment)}${where}</p>${told}`;
  if (person.appointment) return `<p class="plan-line"><strong>Scheduled Appt</strong> ${esc(person.appointment)}${where}</p>${told}`;
  if (person.reachOutDate) return `<p><strong>Reach out</strong> ${esc(person.reachOutDate)}</p>`;
  return "";
}

function planParts(person) {
  const key = person.rosterStatusKey;
  if (visitAlreadyDone(person)) return visitedPlanParts(person);
  if (key === "reach_out" && person.reachOutDate) return { date: reachOutParts(person.reachOutDate), time: "", kind: "reach_out", place: "" };
  if (key === "driveby") {
    const parts = person.appointment ? appointmentParts(person.appointment) : { date: "", time: "" };
    return { ...parts, kind: "", place: "Drive by" };
  }
  if (person.appointment && (key === "scheduled" || key === "reschedule")) {
    return { ...appointmentParts(person.appointment), kind: key === "reschedule" ? "reschedule" : "scheduled", place: person.appointmentPlace || "" };
  }
  if (person.reachOutDate) return { date: reachOutParts(person.reachOutDate), time: "", kind: "", place: "" };
  if (person.appointment) return { ...appointmentParts(person.appointment), kind: "", place: person.appointmentPlace || "" };
  return { date: "", time: "", kind: "", place: "" };
}

function youthVisitorNames() {
  const names = [];
  for (const quorum of ["priests", "teachers"]) {
    for (const row of state?.youthLeadership?.[quorum] || []) {
      if (row.name) names.push(row.name);
    }
    for (const person of youthMembers(quorum)) {
      const name = nameKey(person);
      if (name) names.push(name);
    }
  }
  return [...new Set(names)];
}

function leaderNamesFor(person) {
  if (person?.list === "youth") return youthVisitorNames();
  return (state.presidency || []).map((member) => member.name).filter(Boolean);
}

function assignedCountButton(name, people = eldersPeople(), quorum = "") {
  if (!name) return "";
  const count = people.filter((person) => person.rosterStatusKey === "scheduled" && (person.assigned || []).includes(name)).length;
  if (!count) return "";
  const quorumAttr = quorum ? ` data-quorum="${esc(quorum)}"` : "";
  return `<button type="button" class="assign-count" data-action="show-assigned" data-name="${esc(name)}"${quorumAttr} aria-pressed="${assigneeFilter === name}" aria-label="${count} scheduled ${count === 1 ? "person" : "people"} assigned to ${esc(name)}">${count}</button>`;
}

function assignmentFields(person) {
  const youthVisit = person.list === "youth";
  const assigned = person.assigned || [];
  const members = leaderNamesFor(person);
  const options = (selected) => {
    const extra = selected && !members.includes(selected) ? [selected] : [];
    return ["", ...members, ...extra].map((name) => `<option value="${esc(name)}" ${name === selected ? "selected" : ""}>${esc(name || "—")}</option>`).join("");
  };
  const firstLabel = youthVisit ? "Assigned youth" : "First assigned presidency member";
  const secondLabel = youthVisit ? "Companion" : "Second assigned presidency member";
  return `<form class="assign-row" data-form="assign">
    <span>Assigned</span>
    <select name="assigned-1" aria-label="${firstLabel}">${options(assigned[0] || "")}</select>
    <select name="assigned-2" aria-label="${secondLabel}">${options(assigned[1] || "")}</select>
  </form>`;
}

function saveAssignment(form) {
  if (!selectedPersonId) return;
  const first = form.querySelector("[name=assigned-1]")?.value.trim() || "";
  const second = form.querySelector("[name=assigned-2]")?.value.trim() || "";
  const assigned = [...new Set([first, second].filter(Boolean))].slice(0, 2);
  post(`/api/people/${selectedPersonId}/contact`, { assigned }).then((next) => {
    state = next;
    render();
  }).catch(showError);
}

function assignedVisitorNames(person = selectedPerson()) {
  return (person?.assigned || []).map((name) => String(name || "").trim()).filter(Boolean);
}

function visitedPlanParts(person) {
  const stored = String(person?.sheetColumns?.["Apt Date"] || "").trim();
  const parts = stored ? appointmentParts(stored) : { date: "", time: "" };
  const logged = reachOutParts(person?.lastVisited || person?.sheetColumns?.["Visited On"] || "");
  return {
    date: parts.date || logged,
    time: parts.time || "",
    kind: "visited",
    place: person?.sheetColumns?.["Apt Place"] || person?.appointmentPlace || "",
  };
}

function syncPlanKind(form) {
  if (!form) return;
  const visited = form.querySelector("[name=kind]")?.value === "visited";
  const time = form.querySelector("[name=time]");
  const who = form.querySelector("[name=by]");
  const places = form.querySelector(".place-choices");
  const button = form.querySelector("button[type=submit]");
  if (time) time.hidden = false;
  if (who) who.hidden = !visited || assignedVisitorNames().length > 0;
  if (places) places.hidden = visited;
  if (button) button.textContent = visited ? "Done" : "Schedule";
}

function planForm(person) {
  const current = blankPlanFor === person.id ? { date: "", time: "", kind: "", place: "" } : planParts(person);
  const visited = current.kind === "visited";
  const askWho = visited && !assignedVisitorNames(person).length;
  const choice = (value, label) => `<option value="${value}" ${current.kind === value ? "selected" : ""}>${label}</option>`;
  const visitors = leaderNamesFor(person);
  return `<form class="appointment-row" data-form="plan">
    <input name="date" type="date" aria-label="Date" required value="${esc(current.date)}">
    <input name="time" type="time" aria-label="Time" value="${esc(current.time)}">
    <select name="kind" aria-label="What this date is" required>
      <option value="" ${current.kind ? "" : "selected"}>What</option>
      ${choice("reach_out", "Reach out")}
      ${choice("scheduled", "Scheduled Appt")}
      ${choice("reschedule", "Re-Schedule")}
      ${choice("visited", "Visited")}
    </select>
    <select name="by" aria-label="Who visited" ${askWho ? "" : "hidden"}>
      <option value="">Who</option>
      ${visitors.map((name) => `<option value="${esc(name)}">${esc(name)}</option>`).join("")}
    </select>
    ${placeChoice(current.place, visited)}
    <button class="tiny primary" type="submit">${visited ? "Done" : "Schedule"}</button>
  </form>`;
}

function reachOutParts(value) {
  const match = String(value || "").trim().match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?$/);
  if (!match) return "";
  let year = match[3] ? Number(match[3]) : 2026;
  if (year < 100) year += 2000;
  return `${year}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`;
}

function appointmentParts(appointment) {
  const match = String(appointment || "").match(/^(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?\s+(\d{1,2}):(\d{2})\s*(AM|PM)/i);
  if (!match) return { date: "", time: "" };
  let year = match[3] ? Number(match[3]) : 2026;
  if (year < 100) year += 2000;
  let hour = Number(match[4]);
  if (match[6].toUpperCase() === "PM" && hour < 12) hour += 12;
  if (match[6].toUpperCase() === "AM" && hour === 12) hour = 0;
  return {
    date: `${year}-${match[1].padStart(2, "0")}-${match[2].padStart(2, "0")}`,
    time: `${String(hour).padStart(2, "0")}:${match[5]}`,
  };
}

function factsForm(person) {
  const current = person.priesthood || "";
  const offices = PRIESTHOOD_OFFICES.includes(current) || !current ? PRIESTHOOD_OFFICES : [current, ...PRIESTHOOD_OFFICES];
  const option = (office) => `<option value="${esc(office)}" ${office === current ? "selected" : ""}>${esc(office)}</option>`;
  return `<form class="facts-row" data-form="facts">
    <label>Priesthood
      <select name="priesthood" aria-label="Priesthood">
        <option value="" ${current ? "" : "selected"}></option>
        ${offices.map(option).join("")}
      </select>
    </label>
  </form>`;
}

function specialNotes(person) {
  return `<label class="special-notes">Special notes
    <textarea name="notes" rows="2">${esc(person.notes || "")}</textarea>
  </label>`;
}

function addressField(person) {
  const address = String(person.sheetColumns?.Address || "").trim();
  return `<label class="wide">Address
      <textarea name="address" rows="2">${esc(address)}</textarea>
      <span class="contact-actions">${addressPill(address)}</span>
    </label>`;
}

function contactFields(person, details = false, withAddress = false) {
  const phone = String(person.phone || "").trim();
  const email = String(person.email || "").trim();
  const household = details ? `<label class="wide">Household
      <textarea name="household" rows="4">${esc(person.household || "")}</textarea>
    </label>
    <span class="name-links">${linkedNameButtons(person.household, `data-person="${esc(person.id)}"`)}</span>` : "";
  const address = details || withAddress ? addressField(person) : "";
  return `<form class="contact-fields" data-form="contact">
    ${household}
    ${address}
    <div>
      <label>Phone <input name="phone" type="tel" autocomplete="off" inputmode="tel" value="${esc(formatPhone(phone))}" class="${phone ? "" : "is-missing"}"></label>
      <span class="contact-actions">
        <a class="tiny" data-contact="call" href="${phone ? `tel:${esc(phone)}` : ""}" ${phone ? "" : "hidden"}>Call</a>
        <a class="tiny" data-contact="text" href="${textMessageHref(phone, nameKey(person)) ? esc(textMessageHref(phone, nameKey(person))) : ""}" ${phone ? "" : "hidden"}>Text</a>
      </span>
    </div>
    <div>
      <label>Email <input name="email" type="email" autocomplete="off" inputmode="email" value="${esc(email)}" class="${email ? "" : "is-missing"}"></label>
      <span class="contact-actions">
        <a class="tiny" data-contact="mail" target="_blank" rel="noopener" href="${email ? esc(gmailHref(email, "")) : ""}" ${email ? "" : "hidden"}>Email</a>
      </span>
    </div>
  </form>`;
}

function syncContactLinks(form) {
  const phoneInput = form.querySelector("[name=phone]");
  const emailInput = form.querySelector("[name=email]");
  const phone = phoneInput?.value.trim() || "";
  const email = emailInput?.value.trim() || "";
  const addressInput = form.querySelector("[name=address]");
  const addressLink = form.querySelector("a.address-pill");
  if (addressInput && addressLink) {
    const address = addressInput.value.trim();
    addressLink.hidden = !address;
    addressLink.href = mapsHref(address) || "#";
  }
  phoneInput?.classList.toggle("is-missing", !phone);
  emailInput?.classList.toggle("is-missing", !email);
  const call = form.querySelector("[data-contact=call]");
  const text = form.querySelector("[data-contact=text]");
  const mail = form.querySelector("[data-contact=mail]");
  if (call) {
    call.hidden = !phone;
    call.href = phone ? `tel:${phone}` : "";
  }
  if (text) {
    const target = cardTextTarget(form);
    const href = textMessageHref(phone, target.name);
    text.hidden = !href;
    text.href = href || "";
  }
  if (mail) {
    mail.hidden = !email;
    mail.href = email ? gmailHref(email, "") : "";
    mail.target = "_blank";
  }
  const card = form.closest(".card");
  if (!card) return;
  for (const link of card.querySelectorAll("a[data-reminder]")) {
    const script = link.dataset.script || "";
    if (link.dataset.reminder === "call") {
      link.hidden = !phone;
      link.href = phone ? `tel:${phone}` : "";
    } else if (link.dataset.reminder === "text") {
      link.hidden = !phone;
      link.href = phone ? `sms:${phone}?&body=${encodeURIComponent(script)}` : "";
    } else if (link.dataset.reminder === "email") {
      link.hidden = false;
      link.href = gmailHref(email, script);
    }
  }
}

function contactLine(person) {
  const revealed = state.privateVisible;
  const phone = person.phoneOnFile ? (revealed ? person.phone : "Hidden") : "None on file";
  const email = person.emailOnFile ? (revealed ? person.email : "Hidden") : "None on file";
  return `<p>Phone: ${esc(phone)} · Email: ${esc(email)}</p>`;
}

function lastTouch(person) {
  const attempt = personTouches(person)[0];
  if (!attempt) return "";
  const who = whoLabel(attempt);
  return `${who ? `${who} · ` : ""}${CHANNEL_LABELS[attempt.channel] || attempt.channel} · ${formatShortDate(attempt.date)}`;
}

function whoLabel(attempt) {
  const by = attempt.sheetColumns?.By || "";
  return WHO[by] || by;
}

function personTouches(person) {
  return state.outreachAttempts
    .filter((attempt) => attempt.personId === person.id)
    .slice()
    .sort((a, b) => String(b.date).localeCompare(String(a.date)) || String(b.createdAt).localeCompare(String(a.createdAt)));
}

function stepper(person) {
  if (person.outreachStatus === "declined") return `<p class="pill declined">Declined</p>`;
  const status = person.outreachStatus;
  const steps = [
    ["Contacted", ["awaiting_reply", "replied", "scheduled", "completed"].includes(status)],
    ["Replied", ["replied", "scheduled", "completed"].includes(status)],
    ["On the quorum calendar", ["scheduled", "completed"].includes(status)],
  ];
  return `<div class="steps">${steps.map(([label, done]) => `<span class="step${done ? " done" : ""}">${done ? "Done · " : ""}${label}</span>`).join("")}</div>`;
}

function statusSentence(person) {
  const attempt = person.latestAttempt;
  const visit = person.visits.find((item) => item.status === "scheduled");
  if (person.outreachStatus === "not_contacted") return "No outreach is logged yet.";
  if (person.outreachStatus === "awaiting_reply" && attempt) {
    return `Contacted by ${CHANNEL_LABELS[attempt.channel].toLowerCase()} on ${formatDate(attempt.date)}. Waiting for a reply.`;
  }
  if (person.outreachStatus === "replied" && attempt) {
    return `Replied by ${CHANNEL_LABELS[attempt.channel].toLowerCase()} on ${formatDate(attempt.date)}. Choose an open slot to record the visit.`;
  }
  if (visit) {
    return `Scheduled ${formatDate(visit.date)} · ${visit.slotLabel}, after a ${CHANNEL_LABELS[visit.replyChannel].toLowerCase()} reply. Recorded for the ${state.calendarName}.`;
  }
  if (person.outreachStatus === "completed") return "The last scheduled visit is marked complete.";
  if (person.outreachStatus === "declined" && attempt) return `Declined on ${formatDate(attempt.date)}.`;
  return "";
}

function personActions(person) {
  if (person.outreachStatus === "scheduled") {
    return `<button type="button" class="primary" data-action="show-month">Show the scheduled slot</button>
      <button type="button" class="ghost" data-action="form" data-form="outreach">Log outreach</button>`;
  }
  if (person.outreachStatus === "replied" || person.outreachStatus === "awaiting_reply") {
    return `<button type="button" class="primary" data-action="form" data-form="schedule">They replied — schedule the visit</button>
      <button type="button" class="ghost" data-action="form" data-form="outreach">Log outreach</button>`;
  }
  return `<button type="button" class="primary" data-action="form" data-form="outreach">Log outreach</button>
    <button type="button" class="ghost" data-action="form" data-form="schedule">They replied — schedule the visit</button>`;
}

function outreachForm() {
  return `<form class="stack banner" data-form="outreach">
      <h3>Log outreach</h3>
      ${channelFields("channel")}
      <label>Date <input name="date" type="date" required value="${todayIso()}"></label>
      <label>Status
        <select name="status">
          <option value="contacted">Contacted</option>
          <option value="no_reply">No reply</option>
          <option value="replied">Replied, time not chosen</option>
          <option value="declined">Declined</option>
          <option value="planned">Planned</option>
        </select>
      </label>
      <label>Notes <textarea name="notes"></textarea></label>
      <button class="primary" type="submit">Save outreach</button>
    </form>`;
}

function scheduleForm(person) {
  const openSlots = state.slots.filter((slot) => slot.status === "open");
  return `<form class="stack banner" data-form="schedule">
      <h3>Schedule ${esc(personLabel(person))}</h3>
      <p>They replied. Recording the visit saves the reply channel, the slot, and that it belongs on the ${esc(state.calendarName)} for the presidency. Nothing is sent to Google Calendar.</p>
      ${channelFields("replyChannel")}
      <label>Reply date <input name="replyDate" type="date" required value="${todayIso()}"></label>
      <fieldset>
        <legend>Open slots in ${esc(formatMonth(state.month))}</legend>
        ${openSlots.length ? openSlots.map((slot) => `<label class="check"><input type="radio" name="slot" value="${esc(slot.id)}" required> ${esc(formatDate(slot.date))} · ${esc(slot.label)}</label>`).join("") : `<p>No open slots this month. Change the month and try again.</p>`}
      </fieldset>
      <label>Notes <textarea name="notes"></textarea></label>
      ${presidencyList()}
      <button class="primary" type="submit" ${openSlots.length ? "" : "disabled"}>Record visit for the Elders Quorum Calendar</button>
    </form>`;
}

function channelFields(name) {
  return `<fieldset>
    <legend>Channel</legend>
    <label class="check"><input type="radio" name="${name}" value="text" required checked> Text</label>
    <label class="check"><input type="radio" name="${name}" value="phone"> Phone</label>
    <label class="check"><input type="radio" name="${name}" value="email"> Email</label>
  </fieldset>`;
}

function presidencyList() {
  return `<div>
    <strong>Intended for</strong>
    <ul class="presidency">${state.presidency.map((member) => `<li>${esc(member.name)} — ${esc(member.role)}</li>`).join("")}</ul>
  </div>`;
}

function contactBlock(person) {
  const revealed = state.privateVisible;
  const phone = person.phoneOnFile ? (revealed ? person.phone : "Hidden") : "None on file";
  const email = person.emailOnFile ? (revealed ? person.email : "Hidden") : "None on file";
  return `<details>
    <summary>Contact details and sheet columns</summary>
    <p>Phone: ${esc(phone)}</p>
    <p>Email: ${esc(email)}</p>
    ${person.notes ? `<p>Notes: ${esc(person.notes)}</p>` : ""}
    ${sheetColumnList(person.sheetColumns, person.privateColumns)}
  </details>`;
}

function sheetColumnList(columns, privateColumns = []) {
  const names = Object.keys(columns || {});
  const hidden = (privateColumns || []).filter((name) => !names.includes(name));
  if (!names.length && !hidden.length) return "";
  const items = names.map((name) => `<li>${esc(name)}: ${esc(columns[name])}</li>`);
  hidden.forEach((name) => items.push(`<li>${esc(name)}: Hidden</li>`));
  return `<p>Columns kept from the sheet</p><ul>${items.join("")}</ul>`;
}

function attemptList(person) {
  const attempts = personTouches(person);
  if (state.rosterMode) return outreachTable(attempts);
  if (!attempts.length) return "";
  return `<ul class="history">${attempts.map((attempt) => `<li>
      <strong>${esc(whoLabel(attempt) || CHANNEL_LABELS[attempt.channel] || attempt.channel)}</strong>
      · ${esc(CHANNEL_LABELS[attempt.channel] || attempt.channel)}
      · ${esc(formatShortDate(attempt.date))}
      ${state.rosterMode ? "" : ` · ${esc(STATUS_LABELS[attempt.status] || attempt.status)}`}
      ${attempt.notes ? `<div>${esc(attempt.notes)}</div>` : ""}
    </li>`).join("")}</ul>`;
}

function outreachTable(attempts) {
  const person = selectedPerson();
  const members = leaderNamesFor(person).map((name) => ({ name }));
  const rows = attempts.map((attempt) => outreachEditRow(attempt)).join("");
  const picked = attempts.some((attempt) => outreachPicks.has(attempt.id));
  const remove = rows
    ? `<button type="button" class="tiny ghost remove-outreach" data-action="delete-selected-outreach" ${picked ? "" : "disabled"}>Remove</button>`
    : "";
  return `<div class="cell-table">
    <div class="cell-row outreach-add" data-outreach-add data-person-id="${esc(person?.id || "")}">
      <select name="by" aria-label="Who" ${quietAttrs()}>
        <option value="">Who</option>
        ${members.map((member) => `<option value="${esc(member.name)}">${esc(brotherGivenName(member.name) || member.name)}</option>`).join("")}
      </select>
      <select name="channel" aria-label="How" ${quietAttrs()}>
        <option value="">How</option>
        <option value="text">Text</option>
        <option value="phone">Call</option>
        <option value="email">Email</option>
        <option value="in_person">In person</option>
      </select>
      <input name="date" type="date" aria-label="Date" ${quietAttrs()}>
    </div>
    ${rows}
    ${remove}
  </div>`;
}

function outreachEditRow(attempt) {
  const members = leaderNamesFor(selectedPerson()).map((name) => ({ name }));
  const who = whoLabel(attempt);
  const names = [...new Set([who, ...members.map((member) => member.name)].filter(Boolean))];
  const channels = ["text", "phone", "email", "in_person"];
  if (attempt.channel === "driveby") channels.push("driveby");
  const option = (value, label, selected) => `<option value="${esc(value)}" ${selected ? "selected" : ""}>${esc(label)}</option>`;
  const picked = outreachPicks.has(attempt.id);
  return `<div class="cell-row outreach-edit" data-outreach-edit data-id="${esc(attempt.id)}" data-person-id="${esc(selectedPerson()?.id || "")}">
    <label class="outreach-pick"><input type="checkbox" data-outreach-pick="1" value="${esc(attempt.id)}" ${picked ? "checked" : ""} aria-label="Select this outreach"></label>
    <select name="by" aria-label="Who" ${quietAttrs()}>
      ${option("", "—", !who)}
      ${names.map((name) => option(name, brotherGivenName(name) || name, name === who)).join("")}
    </select>
    <select name="channel" aria-label="How" ${quietAttrs()}>
      ${channels.map((key) => option(key, CHANNEL_LABELS[key] || key, key === attempt.channel)).join("")}
    </select>
    <input name="date" type="date" aria-label="Date" value="${esc(attempt.date || "")}" ${quietAttrs()}>
  </div>`;
}

function commentThreads(targetType, targetId) {
  const all = state.comments.filter((comment) => comment.targetType === targetType && comment.targetId === targetId);
  const replies = new Map();
  for (const comment of all) {
    if (!comment.parentId) continue;
    if (!replies.has(comment.parentId)) replies.set(comment.parentId, []);
    replies.get(comment.parentId).push(comment);
  }
  for (const list of replies.values()) list.sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  return all
    .filter((comment) => !comment.parentId)
    .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
    .map((comment) => ({ comment, replies: replies.get(comment.id) || [] }));
}

function commentList(targetType, targetId) {
  const threads = commentThreads(targetType, targetId);
  if (!threads.length) return "";
  return threads.map(({ comment, replies }) => `<article class="comment" id="comment-${esc(comment.id)}">
    ${commentBody(comment)}
    ${commentNeedsAnswer(comment) ? `<p class="needs-answer">Needs an answer</p>${answerTools(comment.id)}` : ""}
    ${comment.resolvedAt ? `<p class="muted">Resolved</p>` : ""}
    ${replies.map((reply) => `<div class="reply">${commentBody(reply)}</div>`).join("")}
  </article>`).join("");
}

function commentNeedsAnswer(comment) {
  return (state.openMessages || []).some((message) => message.id === comment.id);
}

function commentBody(comment) {
  if (editingCommentId === comment.id) {
    return `<form class="stack" data-form="edit-comment" autocomplete="off">
      <input type="hidden" name="id" value="${esc(comment.id)}">
      <label>Correct this note <textarea class="quiet-field" required ${quietAttrs()} inputmode="text" enterkeyhint="done" readonly>${esc(comment.body)}</textarea></label>
      <div class="mention-menu" hidden></div>
      <div class="comment-actions">
        <button class="tiny primary" type="submit">Save</button>
        <button type="button" class="tiny" data-action="cancel-edit">Cancel</button>
      </div>
    </form>`;
  }
  return `<div class="comment-text">${mentionHtml(comment.body)}</div>
    <div class="comment-actions">
      <button type="button" class="tiny" data-action="edit-comment" data-id="${esc(comment.id)}">Edit</button>
      <button type="button" class="tiny" data-action="delete-comment" data-id="${esc(comment.id)}">Delete</button>
    </div>`;
}

function answerTools(commentId) {
  return `<form class="stack reply-form" data-form="reply" autocomplete="off">
    <input type="hidden" name="parentId" value="${esc(commentId)}">
    <label>Response <textarea class="quiet-field" required placeholder="Write a response" ${quietAttrs()} inputmode="text" enterkeyhint="done" readonly></textarea></label>
    <div class="mention-menu" hidden></div>
    <div class="comment-actions">
      <button class="tiny primary" type="submit">Respond</button>
      <button type="button" class="tiny" data-action="resolve-comment" data-id="${esc(commentId)}">Resolve</button>
    </div>
  </form>`;
}

function mentionHtml(body) {
  const names = [...(state.presidency || []).map((member) => member.name), ...mentionChoices().map((member) => member.name)]
    .filter(Boolean)
    .sort((a, b) => b.length - a.length);
  let html = esc(body);
  for (const name of names) {
    html = html.replaceAll(`@${esc(name)}`, `<span class="mention">@${esc(name)}</span>`);
  }
  return html;
}

function commentForm(targetType, targetId) {
  return `<form class="stack" data-form="comment" autocomplete="off">
    <input type="hidden" name="targetType" value="${esc(targetType)}">
    <input type="hidden" name="targetId" value="${esc(targetId)}">
    <label>Comment <textarea class="quiet-field" required placeholder="Write a note. Type @ to ask someone a question." ${quietAttrs()} inputmode="text" enterkeyhint="done" readonly></textarea></label>
    <div class="mention-menu" hidden></div>
    <button class="primary" type="submit">Add comment</button>
  </form>`;
}

function monthView() {
  const groups = groupSlots(state.slots);
  const selected = state.slots.find((slot) => slot.id === selectedSlotId);
  return `<section class="layout">
    <div>
      <div class="card" style="margin-bottom:12px">
        <h2>${esc(formatMonth(state.month))}</h2>
        <p class="muted">Wednesday slots are 7:00, 7:15, 7:30, and 7:45 pm. Sunday slots are before church and after church. Sacrament meeting starts ${esc(state.sacrament.starts)} and concludes ${esc(state.sacrament.concludes)}.</p>
      </div>
      ${groups.map((group) => `<article class="card day">
        <h3>${esc(formatDate(group.date))}${group.date === todayIso() ? " · today" : ""}</h3>
        ${group.dayType === "sunday" ? `<p class="muted">Sacrament meeting ${esc(state.sacrament.starts)} – ${esc(state.sacrament.concludes)}</p>` : ""}
        <div class="slots">${group.slots.map((slot) => slotButton(slot)).join("")}</div>
      </article>`).join("")}
    </div>
    <div class="card">${selected ? slotDetail(selected) : `<h2>Slots</h2><p class="empty">Choose an open slot to schedule a reply, or a taken slot to read comments.</p>${presidencyList()}`}</div>
  </section>`;
}

function groupSlots(slots) {
  const groups = [];
  for (const slot of slots) {
    let group = groups.find((item) => item.date === slot.date);
    if (!group) {
      group = { date: slot.date, dayType: slot.dayType, slots: [] };
      groups.push(group);
    }
    group.slots.push(slot);
  }
  return groups;
}

function slotButton(slot) {
  const person = state.people.find((item) => item.id === slot.personId);
  const occupied = slot.status !== "open";
  const availability = slot.status === "completed" ? "Done" : occupied ? "Taken" : "Open";
  return `<button type="button" class="slot ${slot.status}" data-action="select-slot" data-id="${esc(slot.id)}" data-slot-status="${esc(slot.status)}" aria-pressed="${slot.id === selectedSlotId}">
    <strong>${esc(slot.label)}</strong>
    <span class="pill ${occupied ? "taken" : "open"}">${availability}</span>
    <small>${occupied ? esc(person?.displayName || "Scheduled") : esc(slot.detail || "Available")}</small>
  </button>`;
}

function slotDetail(slot) {
  if (slot.status === "open" || detailForm === "schedule-slot") {
    return scheduleSlotForm(slot);
  }
  const visit = state.visits.find((item) => item.id === slot.visitId);
  const person = state.people.find((item) => item.id === slot.personId);
  if (!visit) return `<p>That slot is no longer taken.</p>`;
  return `<h2>${esc(formatDate(visit.date))}</h2>
    <p><strong>${esc(visit.slotLabel)}</strong> · ${esc(person ? personLabel(person) : "Person")}</p>
    <p>Reply by ${esc(CHANNEL_LABELS[visit.replyChannel] || visit.replyChannel)}. Status: ${esc(visit.status)}.</p>
    <p>Recorded for the ${esc(visit.calendar.name)}. ${visit.calendar.externalEventId ? "Linked to Google Calendar." : "Not sent to Google Calendar yet."}</p>
    ${presidencyList()}
    <div class="actions">
      ${visit.status === "scheduled" ? `<button type="button" class="primary" data-action="complete-visit" data-id="${esc(visit.id)}">Mark complete</button>` : ""}
      ${visit.status !== "cancelled" ? `<button type="button" class="ghost" data-action="cancel-visit" data-id="${esc(visit.id)}">Cancel visit</button>` : ""}
      <button type="button" class="ghost" data-action="select-person" data-id="${esc(visit.personId)}">Open person</button>
    </div>
    <h3>Comments</h3>
    ${commentList("visit", visit.id)}
    ${commentForm("visit", visit.id)}`;
}

function scheduleSlotForm(slot) {
  return `<form class="stack" data-form="schedule-slot">
    <h2>${esc(formatDate(slot.date))}</h2>
    <p><strong>${esc(slot.label)}</strong> is open. ${esc(slot.detail || "")}</p>
    ${state.people.length ? `<label>Who replied
      <select name="personId" required>
        <option value="">Choose a person</option>
        ${state.people.slice().sort((a, b) => nameKey(a).localeCompare(nameKey(b), "en", { sensitivity: "base" })).map((person) => `<option value="${esc(person.id)}" ${person.id === selectedPersonId ? "selected" : ""}>${esc(personLabel(person))}</option>`).join("")}
      </select>
    </label>` : `<p>Add or import a person before scheduling this slot.</p>`}
    ${channelFields("replyChannel")}
    <label>Reply date <input name="replyDate" type="date" required value="${todayIso()}"></label>
    <label>Notes <textarea name="notes"></textarea></label>
    ${presidencyList()}
    <button class="primary" type="submit" ${state.people.length ? "" : "disabled"}>Record visit for the Elders Quorum Calendar</button>
  </form>`;
}

function importView() {
  const preview = importPreview;
  return `<section class="card stack">
    <h2>Import a spreadsheet export</h2>
    <p>Export the outreach sheet as CSV and upload it here. Extra columns stay on each person. Phone and email columns stay hidden until you show contact details.</p>
    <p>Phone numbers and email addresses stay hidden until you show contact details.</p>
    <p><a href="/template.csv">Download a header-only template</a>. It has no member rows.</p>
    <label>CSV file <input id="csv-file" type="file" accept=".csv,text/csv"></label>
    ${preview ? previewBlock(preview) : ""}
    ${importResult ? `<p class="banner">Imported ${importResult.imported}. Skipped ${importResult.skipped.length}.${skipReasons(importResult.skipped)}</p>` : ""}
    ${authRequired ? "" : `<button type="button" class="ghost" data-action="reset">Clear portal data</button>`}
  </section>`;
}

function previewBlock(preview) {
  const fields = [
    ["name", "Name"],
    ["phone", "Phone"],
    ["email", "Email"],
    ["household", "Household"],
    ["notes", "Notes"],
    ["channel", "Channel"],
    ["date", "Date"],
    ["status", "Status"],
  ];
  return `<form class="stack" data-form="import">
    <p><strong>${preview.rowCount}</strong> data rows · ${preview.headers.length} columns. Cell values are not shown here.</p>
    <div class="counts">${preview.headers.map((header) => `<span class="count">${esc(header)}: ${preview.nonEmptyCounts[header] || 0}${preview.privateHeaders.includes(header) ? " · private" : ""}</span>`).join("")}</div>
    <label>These rows are
      <select name="kind">
        <option value="people">People</option>
        <option value="outreach">Outreach attempts</option>
      </select>
    </label>
    <p class="muted">If a people row also has a channel and a date, an outreach attempt is saved with that person.</p>
    ${fields.map(([field, label]) => `<label>${label}
      <select name="map-${field}">${headerOptions(preview.headers, preview.suggestedMapping[field])}</select>
    </label>`).join("")}
    <label>If an outreach row has no channel, record it as
      <select name="defaultChannel">
        <option value="">Skip the row</option>
        <option value="text">Text</option>
        <option value="phone">Phone</option>
        <option value="email">Email</option>
      </select>
    </label>
    <button class="primary" type="submit">Import into the portal</button>
  </form>`;
}

function headerOptions(headers, selected) {
  const options = [`<option value="">Skip</option>`];
  for (const header of headers) {
    options.push(`<option value="${esc(header)}"${header === selected ? " selected" : ""}>${esc(header)}</option>`);
  }
  return options.join("");
}

function skipReasons(skipped) {
  if (!skipped.length) return "";
  const counts = {};
  for (const item of skipped) counts[item.reason] = (counts[item.reason] || 0) + 1;
  return ` ${Object.entries(counts).map(([reason, count]) => `${count} ${reason}`).join(", ")}.`;
}

function formatShortDate(iso) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
}

function formatDate(iso) {
  if (!iso) return "";
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day)).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
    timeZone: "UTC",
  });
}

function formatMonth(month) {
  const [year, monthNumber] = month.split("-").map(Number);
  return new Date(Date.UTC(year, monthNumber - 1, 1)).toLocaleDateString("en-US", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  });
}

function esc(value) {
  return String(value ?? "").replace(/[&<>"']/g, (char) => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;",
  }[char]));
}
