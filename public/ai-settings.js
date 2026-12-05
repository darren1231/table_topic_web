(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.AiSettings = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  function copy(value) { return JSON.parse(JSON.stringify(value)); }

  function createAiSettingsOwner({ initial, write, validate }) {
    let root = copy(initial);

    function checked(value) {
      const next = copy(value);
      if (!validate(next)) throw new TypeError('Invalid AI settings');
      return next;
    }
    function commit(next, persist = true) {
      const candidate = checked(next);
      if (persist) write(JSON.stringify(candidate));
      root = candidate;
      return getSnapshot();
    }
    function getProject(id) {
      const project = root.projects.find(item => item.id === id);
      return project ? copy(project) : null;
    }
    function selectProject(id) {
      if (!root.projects.some(project => project.id === id)) return false;
      commit({ ...root, activeId: id });
      return true;
    }
    function updateProject(id, changes) {
      const exists = root.projects.some(project => project.id === id);
      if (!exists) return false;
      commit({ ...root, projects: root.projects.map(project => project.id === id
        ? { ...project, ...copy(changes) } : project) });
      return true;
    }
    function saveManagedProject(id, changes) {
      const next = { ...root, activeId: id, projects: root.projects.map(project =>
        project.id === id ? { ...project, ...copy(changes) } : project) };
      if (!next.projects.some(project => project.id === id)) return false;
      commit(next);
      return true;
    }
    function createProject(project, { select = false } = {}) {
      if (root.projects.some(item => item.id === project.id)) return false;
      commit({ ...root, activeId: select ? project.id : root.activeId,
        projects: [...root.projects, copy(project)] });
      return true;
    }
    function deleteProject(id) {
      if (!root.projects.some(project => project.id === id)) return false;
      const projects = root.projects.filter(project => project.id !== id);
      if (!projects.length) throw new TypeError('At least one AI project is required');
      commit({ ...root, projects,
        activeId: root.activeId === id ? projects[0].id : root.activeId });
      return true;
    }
    function getSnapshot() { return copy(root); }
    function getActiveProject() {
      return getProject(root.activeId) || copy(root.projects[0]);
    }
    function getProjectFor(provider) {
      const project = root.projects.find(item => item.provider === provider);
      return project ? copy(project) : null;
    }
    return { getSnapshot, getProject, getActiveProject, getProjectFor, selectProject,
      updateProject, saveManagedProject, createProject, deleteProject,
      replaceAll(settings, options = {}) { return commit(settings, options.persist !== false); } };
  }
  return { createAiSettingsOwner };
});
