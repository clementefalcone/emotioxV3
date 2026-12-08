import fs from 'fs';

export const trimLogFile = (filePath: string, maxBytes: number, keepBytes: number): void => {
    if (!fs.existsSync(filePath) || fs.statSync(filePath).size <= maxBytes) return;
    const content = fs.readFileSync(filePath);
    fs.writeFileSync(filePath, content.subarray(content.length - keepBytes));
};
