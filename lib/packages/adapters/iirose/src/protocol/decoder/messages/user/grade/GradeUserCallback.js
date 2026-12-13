export const parseGradeUserCallback = (message) => {
    if (message.startsWith('|_')) {
        const parts = message.substring(2).split('#');
        if (parts.length === 2) {
            const score = parseInt(parts[0], 10);
            const multiplier = parseFloat(parts[1]);
            if (!isNaN(score) && !isNaN(multiplier)) {
                return { score, multiplier };
            }
        }
    }
    return null;
};
