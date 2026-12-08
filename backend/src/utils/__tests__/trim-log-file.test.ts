import fs from 'fs';
import os from 'os';
import path from 'path';
import { describe, expect, it } from 'vitest';
import { trimLogFile } from '../trim-log-file';

const writeLog = (content: string): string => {
    const filePath = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'trim-log-')), 'stderr.log');
    fs.writeFileSync(filePath, content);
    return filePath;
};

describe('trimLogFile', () => {
    it('keeps only the newest bytes once the file exceeds the limit', () => {
        const filePath = writeLog('old-old-new');
        trimLogFile(filePath, 10, 3);
        expect(fs.readFileSync(filePath, 'utf8')).toBe('new');
    });

    it('leaves a file within the limit untouched', () => {
        const filePath = writeLog('small');
        trimLogFile(filePath, 10, 3);
        expect(fs.readFileSync(filePath, 'utf8')).toBe('small');
    });

    it('ignores a missing file', () => {
        expect(() => trimLogFile(path.join(os.tmpdir(), 'missing-trim-log.log'), 10, 3)).not.toThrow();
    });
});
