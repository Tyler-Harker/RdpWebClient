import { execFile } from "node:child_process";
import { promises as fs } from "node:fs";
import { promisify } from "node:util";

const exec = promisify(execFile);

export const HELPER_PATH = "/usr/local/bin/rdp-client-usb-grant";

export type HelperStatus = {
  installed: boolean;
  callable: boolean;
  reason?: string;
};

export async function helperStatus(): Promise<HelperStatus> {
  try {
    await fs.access(HELPER_PATH);
  } catch {
    return { installed: false, callable: false, reason: "Helper not installed" };
  }
  try {
    const { stdout } = await exec("sudo", ["-nl", HELPER_PATH], {
      timeout: 3000,
    });
    if (!stdout.trim()) {
      return {
        installed: true,
        callable: false,
        reason: "sudoers does not allow passwordless invocation",
      };
    }
    return { installed: true, callable: true };
  } catch (err) {
    const e = err as { stderr?: string; message?: string };
    return {
      installed: true,
      callable: false,
      reason: e.stderr?.trim() || e.message || "sudo -n check failed",
    };
  }
}

export type GrantResult = {
  ok: boolean;
  stdout: string;
  stderr: string;
  reason?: string;
};

export async function grantUsb(id: string): Promise<GrantResult> {
  if (!/^[0-9a-fA-F]{4}:[0-9a-fA-F]{4}$/.test(id)) {
    return { ok: false, stdout: "", stderr: "", reason: "Invalid VID:PID" };
  }
  try {
    const { stdout, stderr } = await exec("sudo", ["-n", HELPER_PATH, id], {
      timeout: 8000,
    });
    return { ok: true, stdout, stderr };
  } catch (err) {
    const e = err as {
      stdout?: string;
      stderr?: string;
      code?: number;
      message?: string;
    };
    return {
      ok: false,
      stdout: e.stdout ?? "",
      stderr: e.stderr ?? "",
      reason: e.message,
    };
  }
}
