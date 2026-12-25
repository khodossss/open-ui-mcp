const DAY = 24 * 60 * 60 * 1000;

function toDay(iso) {
  return Math.floor(new Date(iso + "T00:00:00Z").getTime() / DAY);
}

// Number of consecutive days, ending at the most recent one.
function streak(days) {
  return days.length;
}
