export function careSuggestion(reminders, now) {
    const tomorrow = new Date(now);
    if (tomorrow.getHours() < 18)
        return;
    tomorrow.setDate(tomorrow.getDate() + 1);
    return reminders.find((row) => row.careTopic &&
        !row.careReviewed &&
        new Date(row.at).toDateString() === tomorrow.toDateString());
}
