import type { TreeNode } from "../../types";

export type UsageSortOptions = {
  frequency: boolean;
  recent: boolean;
};

const DAY_MS = 24 * 60 * 60 * 1000;

export const bookmarkUsageScore = (node: TreeNode, options: UsageSortOptions, now = Date.now()) => {
  let score = 0;
  if (options.frequency) {
    score += Math.min(node.count ?? 0, 20) * 10;
  }
  if (options.recent && node.lastUsedAt) {
    const ageDays = Math.max(0, (now - node.lastUsedAt) / DAY_MS);
    score += 120 * Math.pow(0.5, ageDays / 7);
  }
  return score;
};

export const withUsage = <T extends TreeNode>(node: T, usageMap: Record<string, { count?: number, lastUsedAt?: number }>) => {
  return { ...node, ...(usageMap[node.id] ?? {}) };
};

export const compareUsage = (a: TreeNode, b: TreeNode, options: UsageSortOptions) => {
  return bookmarkUsageScore(b, options) - bookmarkUsageScore(a, options)
    || (b.dateAdded ?? 0) - (a.dateAdded ?? 0)
    || a.title.localeCompare(b.title);
};

export const sortByUsage = <T extends TreeNode>(items: T[], options: UsageSortOptions) => {
  if (!options.frequency && !options.recent) {
    return [...items];
  }
  return [...items].sort((a, b) => compareUsage(a, b, options));
};

export const groupUsageScore = (items: TreeNode[], options: UsageSortOptions) => {
  const scores = items.filter(item => item.url)
    .map(item => bookmarkUsageScore(item, options))
    .sort((a, b) => b - a);
  if (!scores.length) {
    return 0;
  }
  const topThree = scores.slice(0, 3);
  const average = topThree.reduce((total, score) => total + score, 0) / topThree.length;
  return scores[0] * 0.7 + average * 0.3;
};
