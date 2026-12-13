export default (message, color) => {
    const data = {
        t: message,
        c: color,
        v: 0,
    };
    return `~${JSON.stringify(data)}`;
};
