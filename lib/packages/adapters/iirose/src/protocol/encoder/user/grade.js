export const gradeUser = (uid, score) => {
    return `+_*${uid} ${score}`;
};
export const cancelGradeUser = (uid) => {
    return `+_*${uid} !`;
};
