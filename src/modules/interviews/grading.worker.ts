import {parentPort,workerData} from 'node:worker_threads';
import {gradeCode} from './grading.js';
import type {TestCase} from './grading.js';
const {code,cases}=workerData as {code:string;cases:TestCase[]};
void gradeCode(code,cases).then(result=>parentPort?.postMessage(result)).catch(()=>parentPort?.postMessage(null));
