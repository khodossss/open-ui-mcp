const DEFAULTS = [
  { id: "1", name: "Read 10 pages", done: false, days: ["2026-12-18", "2026-12-19", "2026-12-21"] },
  { id: "2", name: "Morning walk", done: true, days: ["2026-12-20", "2026-12-21"] },
  { id: "3", name: "Drink water", done: false, days: ["2026-12-21"] },
  { id: "4", name: "Stretch", done: false, days: [] },
];

let habits = JSON.parse(localStorage.getItem("habits") || "null") || DEFAULTS;

function save() {
  localStorage.setItem("habits", JSON.stringify(habits));
}

function renderList() {
  const list = document.getElementById("habit-list");
  list.innerHTML = "";
  for (const habit of habits) {
    const row = document.createElement("li");
    row.className = "row";
    row.dataset.id = habit.id;

    const box = document.createElement("input");
    box.type = "checkbox";
    box.checked = habit.done;
    box.setAttribute("aria-label", habit.name);
    box.addEventListener("change", () => {
      habit.done = box.checked;
      save();
    });

    const name = document.createElement("span");
    name.className = "name";
    name.textContent = habit.name;

    const count = document.createElement("span");
    count.className = "streak";
    count.textContent = streak(habit.days) + "d";

    row.append(box, name, count);
    list.append(row);
  }
}

for (const tab of document.querySelectorAll(".tab")) {
  tab.addEventListener("click", () => {
    document.querySelectorAll(".tab").forEach((t) => t.classList.toggle("active", t === tab));
    document.querySelectorAll(".panel").forEach((p) => (p.hidden = p.id !== tab.dataset.tab));
    if (tab.dataset.tab === "history") loadHistory();
  });
}

function fetchHistory() {
  return new Promise((resolve) => setTimeout(() => resolve([]), 1200));
}

async function loadHistory() {
  const el = document.getElementById("history-content");
  el.textContent = "Loading...";
  const items = await fetchHistory();
  el.textContent = items.length ? items.join(", ") : "No data";
}

const sheet = document.getElementById("sheet");
document.getElementById("open-sheet").addEventListener("click", () => (sheet.hidden = false));
document.getElementById("close-sheet").addEventListener("click", () => (sheet.hidden = true));
document.getElementById("save-habit").addEventListener("click", () => {
  const input = document.getElementById("habit-name");
  if (!input.value.trim()) return;
  habits.push({ id: String(Date.now()), name: input.value.trim(), done: false, days: [] });
  input.value = "";
  save();
  renderList();
  sheet.hidden = true;
});

renderList();
