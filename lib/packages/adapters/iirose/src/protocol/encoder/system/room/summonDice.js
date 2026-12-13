export default function summonDice(diceId) {
    if (diceId >= 0 && diceId <= 7) {
        return `)@${diceId}`;
    }
    return null;
}
