export default (username, time, intro?: string) => {
  return `!hw["4","${username}","${time}","${intro || 'undefined'}"]`
}
