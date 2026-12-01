interface CareReminder {
  id: string
  at: number
  careTopic: string
  careReviewed: boolean
}

// Only offer tomorrow's events during an ordinary private-chat opportunity.
export function careSuggestion(reminders: CareReminder[], now: number) {
  const tomorrow = new Date(now)
  if (tomorrow.getHours() < 18) return
  tomorrow.setDate(tomorrow.getDate() + 1)
  return reminders.find(row => row.careTopic && !row.careReviewed &&
    new Date(row.at).toDateString() === tomorrow.toDateString())
}
