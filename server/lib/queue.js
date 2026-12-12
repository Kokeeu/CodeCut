const os = require('os');

const MAX_CONCURRENT = Math.min(2, Math.max(1, os.cpus().length));
const DEFAULT_MAX_QUEUE_SIZE = 24;

class JobQueue {
  constructor(maxConcurrent = MAX_CONCURRENT, maxQueueSize = DEFAULT_MAX_QUEUE_SIZE) {
    this.queue = [];
    this.activeJobs = new Set();
    this.maxConcurrent = Math.max(1, maxConcurrent);
    this.maxQueueSize = Math.max(1, maxQueueSize);
    this.sequence = 0;
  }

  enqueue(jobId, jobFn, { priority = 0 } = {}) {
    if (this.queue.length >= this.maxQueueSize) {
      const error = new Error('La cola está llena. Espera a que termine algún trabajo e inténtalo de nuevo.');
      error.status = 429;
      return Promise.reject(error);
    }
    return new Promise((resolve, reject) => {
      this.queue.push({
        jobId,
        jobFn,
        priority,
        sequence: this.sequence++,
        resolve,
        reject,
      });
      this.queue.sort((a, b) => b.priority - a.priority || a.sequence - b.sequence);
      this.processQueue();
    });
  }

  cancel(jobId) {
    const index = this.queue.findIndex((job) => job.jobId === jobId);
    if (index < 0) return false;
    const [job] = this.queue.splice(index, 1);
    job.resolve({ cancelled: true });
    return true;
  }

  _runJob(job) {
    this.activeJobs.add(job.jobId);
    Promise.resolve()
      .then(() => job.jobFn())
      .then((result) => job.resolve(result))
      .catch((err) => job.reject(err))
      .finally(() => {
        this.activeJobs.delete(job.jobId);
        this.processQueue();
      });
  }

  processQueue() {
    while (this.queue.length > 0 && this.activeJobs.size < this.maxConcurrent) {
      const job = this.queue.shift();
      this._runJob(job);
    }
  }

  getQueueStatus() {
    return {
      queued: this.queue.length,
      active: this.activeJobs.size,
      maxConcurrent: this.maxConcurrent,
    };
  }

  getPositionInQueue(jobId) {
    const index = this.queue.findIndex((j) => j.jobId === jobId);
    return index === -1 ? null : index + 1;
  }
}

const exportQueue = new JobQueue(MAX_CONCURRENT, 20);
const youtubeQueue = new JobQueue(2, 30);

module.exports = {
  JobQueue,
  exportQueue,
  youtubeQueue,
  jobQueue: exportQueue,
  MAX_CONCURRENT,
};
