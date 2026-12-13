// The numeric x.y.z core of a version. This fork's builds carry a "-localN"
// suffix on the upstream release they are based on (1.11.32-local1 is up to
// date with 1.11.32, behind 1.11.33); the suffix must not be compared, as
// Number('32-local1') is NaN and would hide every update.
const versionCore = (version: string): number[] =>
    version.split(/[-+]/, 1)[0].split('.').map(Number);

// Helper to compare semantic versions (v1 > v2)
export const isNewerVersion = (latest: string, current: string): boolean => {
    try {
        const latestParts = versionCore(latest);
        const currentParts = versionCore(current);

        while (latestParts.length > 0 || currentParts.length > 0) {
            const num1 = latestParts.shift() ?? 0;
            const num2 = currentParts.shift() ?? 0;
            if (num1 > num2) return true;
            if (num1 < num2) return false;
        }
        return false;
    } catch {
        // Fallback to string comparison if parsing fails
        return latest !== current;
    }
};
