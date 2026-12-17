import { canonicalSkillName } from "./skillNames";
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { SKILLS } from "./generated/skillsCatalog";
import { toolAnnotations } from "./toolAnnotations";
import { currentAuth, runLoggedTool, toolResult } from "./toolRuntime";
import type { Env } from "./types";

const selector = {
  name: z.string().describe("Exact official skill name from list_skills."),
  version: z.string().optional().describe("Version from discovery. Refresh the skill if its version changes.")
};

function loadSkill({ name, version }: { name: string; version?: string }) {
  const skill = SKILLS.find(item => canonicalSkillName(item.name) === canonicalSkillName(name));
  if (!skill) throw new Error("Unknown official skill. Use list_skills to discover available names.");
  if (version !== undefined && version !== skill.version) {
    throw new Error("Skill version changed. Call list_skills and reload the current instructions.");
  }
  return skill;
}

export function registerSkillTools(server: McpServer, env: Env) {
  server.registerTool(
    "list_skills",
    {
      title: "List Scalev skills",
      description: "Discover official workflows for Scalev Apps, HTML Mode landing pages and checkout flows. Local metadata only. Load a relevant guide with get_skill.",
      annotations: toolAnnotations("List Scalev skills", "local_read"),
      inputSchema: { query: z.string().optional().describe("Filter names and descriptions by keywords.") }
    },
    async ({ query }) => runLoggedTool(env, currentAuth(), { toolName: "list_skills" }, () => {
      const terms = (query || "").toLowerCase().split(/[-\s]+/).filter(Boolean);
      const data = SKILLS.filter(skill => {
        const text = (skill.name + " " + skill.description).toLowerCase();
        return terms.every(term => text.includes(term));
      }).map(({ name, description, version }) => ({ name, description, version }));
      return toolResult({ data });
    })
  );

  server.registerTool(
    "get_skill",
    {
      title: "Read a Scalev skill",
      description: "Load one official workflow and its resource paths. Use the recommended_skill from search or a name from list_skills. This local lookup grants no access and performs no actions.",
      annotations: toolAnnotations("Read a Scalev skill", "local_read"),
      inputSchema: selector
    },
    async input => runLoggedTool(env, currentAuth(), { toolName: "get_skill" }, () => {
      const { resources, ...skill } = loadSkill(input);
      return toolResult({ ...skill, resources: resources.map(resource => resource.path) });
    })
  );

  server.registerTool(
    "get_skill_resource",
    {
      title: "Read a Scalev skill resource",
      description: "Read one reference or text asset listed by get_skill. Pass the same name and version. Files are bundled locally and never executed.",
      annotations: toolAnnotations("Read a Scalev skill resource", "local_read"),
      inputSchema: { ...selector, path: z.string().describe("Exact relative path from get_skill.resources.") }
    },
    async input => runLoggedTool(env, currentAuth(), { toolName: "get_skill_resource" }, () => {
      const { name, version, resources } = loadSkill(input);
      const resource = resources.find(item => item.path === input.path);
      if (!resource) throw new Error("Unknown skill resource. Use an exact path listed by get_skill.");
      return toolResult({ name, version, ...resource });
    })
  );
}
