  /*
   * Tidy the project ("Navesti poryadok").
   *   ae.projectScan    - what would change (no changes): loose items by kind, unused footage,
   *                       duplicate imports of the same file, missing files, folders to remove.
   *   ae.projectCleanup - one undo group:
   *      1. duplicates of one file -> one item, layers switched to it (replaceSource);
   *      2. unused footage -> "keep" | "archive" (dest.unused) | "delete" (from the project only);
   *      3. loose items -> template folders (root; with deep - also from the user's own folders);
   *      4. folders left empty that are not in the template -> removed.
   * args: { dest, mainName, template: [paths], keep: [folder names], deep, overlays, dedupe, unused, emptyFolders }
   * Files on disk are never touched.
   */
  function folderPath(f) {
    var parts = [], root = app.project.rootFolder;
    while (f && f !== root) { parts.unshift(lower(f.name)); f = f.parentFolder; }
    return parts.join("/");
  }
  function templateSet(args) {
    var t = {}, list = args.template || [];
    for (var i = 0; i < list.length; i++) t[lower(String(list[i]).replace(/\s*\/\s*/g, "/"))] = 1; // строка
    for (var k in args.dest) if (args.dest.hasOwnProperty(k)) t[lower(args.dest[k])] = 1;
    return t;
  }
  function keepSet(args) {
    var t = {}, list = args.keep || [];
    for (var i = 0; i < list.length; i++) t[lower(list[i])] = 1;
    return t;
  }
  function usedCount(it) { try { return it.usedIn ? it.usedIn.length : 0; } catch (e) { return 0; } }
  function isSolid(it) { try { return it.mainSource instanceof SolidSource; } catch (e) { return false; } }
  function fileKey(it) { try { return it.file ? lower(it.file.fsName) : ""; } catch (e) { return ""; } }
  function isMissing(it) { try { return !!it.footageMissing; } catch (e) { return false; } }
  function inside(it, folder) { var f = it.parentFolder; while (f) { if (f === folder) return true; f = f.parentFolder; } return false; }

  // Every footage item of the project + loose items (to sort) + loose folders.
  function tidyPlan(args) {
    var tpl = templateSet(args), keep = keepSet(args), root = app.project.rootFolder;
    var plan = { loose: [], looseFolders: [], footage: [] };
    function walk(folder, looseZone) {
      for (var i = 1; i <= folder.numItems; i++) {
        var it = folder.item(i);
        if (it instanceof FolderItem) {
          if (looseZone === false && (tpl[folderPath(it)] || keep[lower(it.name)])) { collectFootage(it); continue; }
          if (lower(it.name) === "solids" && folder === root) { plan.loose.push(it); collectFootage(it); continue; }
          plan.looseFolders.push(it);
          if (args.deep) walk(it, true); else collectFootage(it);
        } else {
          if (it instanceof FootageItem) plan.footage.push(it);
          plan.loose.push(it);
        }
      }
    }
    function collectFootage(folder) {
      for (var i = 1; i <= folder.numItems; i++) {
        var it = folder.item(i);
        if (it instanceof FolderItem) collectFootage(it); else if (it instanceof FootageItem) plan.footage.push(it);
      }
    }
    walk(root, false);
    return plan;
  }

  function duplicateGroups(footage) {
    var by = {}, order = [], groups = [];
    for (var i = 0; i < footage.length; i++) {
      var k = fileKey(footage[i]);
      if (!k || isSolid(footage[i])) continue;
      if (!by[k]) { by[k] = []; order.push(k); }
      by[k].push(footage[i]);
    }
    for (var j = 0; j < order.length; j++) {
      var g = by[order[j]];
      if (g.length < 2) continue;
      var best = 0;
      for (var b = 1; b < g.length; b++) if (usedCount(g[b]) > usedCount(g[best])) best = b;
      var keepIt = g[best], dups = [];
      for (var d = 0; d < g.length; d++) if (d !== best) dups.push(g[d]);
      groups.push({ keep: keepIt, dups: dups });
    }
    return groups;
  }

  function sortKey(it, args) {
    var key = classify(it, args.mainName || "", args.overlays !== false && !!args.dest.overlays);
    return key && args.dest[key] ? key : null;
  }

  tools["ae.projectScan"] = function (args) {
    if (!app.project) return fail("NO_PROJECT");
    var plan = tidyPlan(args), by = {}, toSort = 0, unused = 0, missing = 0, dupItems = 0, i;
    var groups = duplicateGroups(plan.footage), dupSet = [];
    for (i = 0; i < groups.length; i++) { dupItems += groups[i].dups.length; for (var d = 0; d < groups[i].dups.length; d++) dupSet.push(groups[i].dups[d]); }
    function isDup(it) { for (var q = 0; q < dupSet.length; q++) if (dupSet[q] === it) return true; return false; }
    var archive = args.dest.unused ? ensureFolderLookup(args.dest.unused) : null;
    for (i = 0; i < plan.footage.length; i++) {
      var f = plan.footage[i];
      if (isMissing(f)) missing++;
      if (!isDup(f) && !isSolid(f) && usedCount(f) === 0 && !(archive && inside(f, archive))) unused++;
    }
    for (i = 0; i < plan.loose.length; i++) {
      var it = plan.loose[i];
      if (isDup(it)) continue;
      var k = sortKey(it, args);
      if (k) { by[k] = (by[k] || 0) + 1; toSort++; }
    }
    return { ok: true, toSort: toSort, by: by, unused: unused, duplicates: dupItems, missing: missing, looseFolders: plan.looseFolders.length, deep: !!args.deep };
  };

  // Existing folder by path, without creating it (null if absent).
  function ensureFolderLookup(path) {
    var parts = String(path).split("/"), cur = app.project.rootFolder;
    for (var i = 0; i < parts.length; i++) {
      var name = parts[i].replace(/^\s+|\s+$/g, "");
      if (!name) continue;
      cur = childFolder(cur, name);
      if (!cur) return null;
    }
    return cur;
  }

  function relinkLayers(dup, keepIt) {
    var comps = [], n = 0;
    try { for (var i = 0; i < dup.usedIn.length; i++) comps.push(dup.usedIn[i]); } catch (e) {}
    for (var c = 0; c < comps.length; c++) {
      for (var l = 1; l <= comps[c].numLayers; l++) {
        var L = comps[c].layer(l);
        try { if (L.source === dup) { L.replaceSource(keepIt, false); n++; } } catch (e2) {}
      }
    }
    return n;
  }

  tools["ae.projectCleanup"] = function (args) {
    if (!app.project) return fail("NO_PROJECT");
    var res = { ok: true, moved: 0, by: {}, merged: 0, relinked: 0, archived: 0, deleted: 0, foldersRemoved: 0, folders: 0, missing: 0 };
    var created = { n: 0 };
    undoable(args.undoName, function () {
      var i, plan;
      // 1. duplicates
      if (args.dedupe !== false) {
        var groups = duplicateGroups(tidyPlan(args).footage);
        for (i = 0; i < groups.length; i++) {
          for (var d = 0; d < groups[i].dups.length; d++) {
            res.relinked += relinkLayers(groups[i].dups[d], groups[i].keep);
            if (usedCount(groups[i].dups[d]) === 0) { groups[i].dups[d].remove(); res.merged++; }
          }
        }
      }
      plan = tidyPlan(args);
      // 2. unused footage
      var gone = [];
      if (args.unused === "archive" || args.unused === "delete") {
        var archive = args.unused === "archive" && args.dest.unused ? ensurePath(args.dest.unused, created) : null;
        for (i = 0; i < plan.footage.length; i++) {
          var f = plan.footage[i];
          if (isSolid(f) || usedCount(f) > 0) continue;
          if (archive) { if (!inside(f, archive)) { f.parentFolder = archive; res.archived++; gone.push(f); } }
          else if (args.unused === "delete") { gone.push(f); f.remove(); res.deleted++; }
        }
      }
      function isGone(it) { for (var q = 0; q < gone.length; q++) if (gone[q] === it) return true; return false; }
      // 3. sort loose items
      for (i = 0; i < plan.loose.length; i++) {
        var it = plan.loose[i];
        if (isGone(it)) continue;
        var key = sortKey(it, args);
        if (!key) continue;
        var target = ensurePath(args.dest[key], created);
        if (it === target || it.parentFolder === target) continue;
        it.parentFolder = target;
        res.by[key] = (res.by[key] || 0) + 1; res.moved++;
      }
      // 4. empty loose folders (deepest first; repeat while something was removed)
      if (args.emptyFolders !== false) {
        var again = true;
        while (again) {
          again = false;
          var lf = tidyPlan({ dest: args.dest, template: args.template, keep: args.keep, deep: true }).looseFolders;
          for (i = lf.length - 1; i >= 0; i--) if (lf[i].numItems === 0) { lf[i].remove(); res.foldersRemoved++; again = true; }
        }
      }
      for (i = 0; i < plan.footage.length; i++) if (!isGone(plan.footage[i]) && isMissing(plan.footage[i])) res.missing++;
    });
    res.folders = created.n;
    return res;
  };
