let active = 0;
const waiting = [];
const busy = () =>
  Object.assign(
    new Error("Photo processing is busy. Please try again in a moment."),
    { status: 429, code: "IMAGE_PROCESSING_BUSY" },
  );
async function imageWork(task) {
  if (active >= 1) {
    if (waiting.length >= 4) throw busy();
    await new Promise((resolve, reject) => {
      const entry = {
        resolve: () => {
          clearTimeout(timer);
          resolve();
        },
      };
      const timer = setTimeout(() => {
        const index = waiting.indexOf(entry);
        if (index >= 0) waiting.splice(index, 1);
        reject(busy());
      }, 10000);
      waiting.push(entry);
    });
  } else active++;
  try {
    return await task();
  } finally {
    const next = waiting.shift();
    if (next) next.resolve();
    else active--;
  }
}
module.exports = { imageWork };
