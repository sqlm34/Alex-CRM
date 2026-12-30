// The owner's own canceled test orders, hidden on Dec 30, 2026 because they cluttered the history. They stay in the database, so
// order numbers, totals and links do not change. A reopened one shows again; to bring one back, remove its id.
const hiddenOrderIds = new Set([
  'J-MT99JBUP-VUJ3', 'J-MVKY1FBF-B814', 'J-MVOEJ8UG-4A42', 'workiz-gmail-3f97ae001cf9ebfaf4b2b4901032a498', 'J-MX2C58WX-8C57',
  'J-MX2C8Y4B-5A6B', 'J-MX2CRZCP-6AA6', 'J-MXG927YM-919F', 'J-MY83EX53-FCRE', 'J-MY83MFB0-C2F3', 'J-MY8QQ40X-B5C6',
  'J-MY912A6N-F5KI', 'J-MY967C14-B04C',
  'J-MYAKC41Z-40YD', // test of the client signature, added in the live file index-hide-test-225-20261230.js
])

export const isHiddenOrder = (job: { id: string; status: string }) => job.status === 'canceled' && hiddenOrderIds.has(job.id)
