import type { TreeNode } from "../../types";

const normalize = (value: string | undefined) => (value ?? "").trim().toLowerCase();

const subsequenceScore = (term: string, target: string) => {
  let termIndex = 0;
  let firstIndex = -1;
  let lastIndex = -1;
  let gaps = 0;
  for (let targetIndex = 0; targetIndex < target.length && termIndex < term.length; targetIndex++) {
    if (target[targetIndex] !== term[termIndex]) {
      continue;
    }
    if (firstIndex === -1) {
      firstIndex = targetIndex;
    } else {
      gaps += targetIndex - lastIndex - 1;
    }
    lastIndex = targetIndex;
    termIndex++;
  }
  if (termIndex !== term.length) {
    return 0;
  }
  return Math.max(12, 56 - gaps * 1.4 - firstIndex * 0.8 - Math.max(target.length - term.length, 0) * 0.04);
};

const scoreText = (term: string, value: string | undefined) => {
  const target = normalize(value);
  if (!term || !target) {
    return 0;
  }
  const index = target.indexOf(term);
  if (index !== -1) {
    return Math.max(20, 126 - index * 1.8 - Math.max(target.length - term.length, 0) * 0.05 + (index === 0 ? 24 : 0));
  }
  return subsequenceScore(term, target);
};

const hostName = (url: string | undefined) => {
  if (!url) {
    return "";
  }
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "";
  }
};

const getSearchFields = (node: TreeNode) => {
  const pathParts = (node.fullPath ?? []).slice(1).map(part => part.title).filter(Boolean);
  const path = pathParts.join(" / ");
  return [
    { value: node.title, weight: 5 },
    { value: node.url, weight: 3.4 },
    { value: hostName(node.url), weight: 3.1 },
    { value: path, weight: 2.8 },
    { value: pathParts.join(" "), weight: 2.5 },
  ];
};

export const fuzzySearchBookmarks = (allBookmark: Record<string, TreeNode>, query: string, limit = 100, usageScore?: (node: TreeNode) => number) => {
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (!terms.length) {
    return [];
  }
  const result: { node: TreeNode, score: number }[] = [];
  Object.values(allBookmark).forEach(node => {
    if (!node.parentId || !node.title) {
      return;
    }
    const fields = getSearchFields(node);
    let score = 0;
    for (const term of terms) {
      const best = Math.max(...fields.map(field => scoreText(term, field.value) * field.weight));
      if (best <= 0) {
        return;
      }
      score += best;
    }
    if (normalize(node.title) === normalize(query)) {
      score += 90;
    }
    score += node.url ? 14 : 5;
    score += usageScore?.(node) ?? 0;
    result.push({ node, score });
  });
  return result
    .sort((a, b) => b.score - a.score || (b.node.dateAdded ?? 0) - (a.node.dateAdded ?? 0))
    .slice(0, limit)
    .map(item => item.node);
};
