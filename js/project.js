// Project Details Logic - Oversight Desktop
// Following HANDOFF.md guidelines for building → space → material hierarchy
// STORAGE_KEY_PREFIX is defined in js/main.js (loaded before this file on project.html)

let currentProject = null;
let currentSubview = null; // null = main, 'workerRoster', 'dailyLog'

// Expose currentProject to window so the redesigned shell (js/shell.js)
// can read the latest state for tab rendering after mutations.
function _publishCurrentProject() {
    try { window.currentProject = currentProject; } catch (e) {}
}
function _shellRefresh() {
    _publishCurrentProject();
    if (window.OverShell && typeof window.OverShell.renderAll === 'function') {
        window.OverShell.renderAll();
    }
}

// Convert stored unit codes to user-facing display strings.
// Storage values stay as legacy codes for backwards compatibility.
function displayUnit(u, fallback) {
    const raw = u == null ? '' : String(u).trim();
    if (!raw) return fallback || '';
    const code = raw.toUpperCase();
    if (code === 'SF' || raw === 'ft^2' || raw === 'ft\u00b2' || raw.toLowerCase() === 'sq ft' || raw.toLowerCase() === 'square feet') {
        return 'ft\u00b2';
    }
    if (code === 'CF' || raw === 'ft^3' || raw === 'ft\u00b3' || raw.toLowerCase() === 'cu ft' || raw.toLowerCase() === 'cubic feet') {
        return 'ft\u00b3';
    }
    if (code === 'LF') return 'LF';
    if (code === 'EA') return 'EA';
    return raw || fallback || '';
}
window.displayUnit = displayUnit;

// Stage name constants matching example_oversight
const STAGE_CONTAINMENT_PREPARATION = 'Containment Preparation';
const STAGE_ACTIVE_ABATEMENT = 'Active Abatement';
const STAGE_CONTAINMENT_CLEARANCE = 'Containment Clearance';
const STAGE_CONTAINMENT_TEARDOWN = 'Containment Teardown';
const STAGE_ABATEMENT_COMPLETED = 'Abatement Completed';

const ALL_STAGES = [
    STAGE_CONTAINMENT_PREPARATION,
    STAGE_ACTIVE_ABATEMENT,
    STAGE_CONTAINMENT_CLEARANCE,
    STAGE_CONTAINMENT_TEARDOWN,
    STAGE_ABATEMENT_COMPLETED
];

// Stages considered "active" for daily log work location (prior to teardown)
const ACTIVE_CONTAINMENT_STAGES = [
    STAGE_CONTAINMENT_PREPARATION,
    STAGE_ACTIVE_ABATEMENT,
    STAGE_CONTAINMENT_CLEARANCE
];

const MODAL_ICON_PENCIL = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 20h9"/><path d="M16.5 3.5a2.121 2.121 0 0 1 3 3L7 19l-4 1 1-4Z"/></svg>';
const MODAL_ICON_TRASH = '<svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6"/></svg>';

const respiratorOptions = ['Half-Face', 'Full-Face', 'PAPR'];

function containmentNameHasContainmentWord(name) {
    return /\bcontainment\b/i.test(String(name || '').trim());
}

/** Returns containment name with " Containment" suffix for document display (matches folder naming). */
function getContainmentDisplayName(name) {
    const base = (name || 'Containment').trim().replace(/\s+Containment$/i, '');
    return base ? `${base} Containment` : 'Containment';
}

function wireContainmentNameSuffix(inputId, suffixId) {
    const nameInput = document.getElementById(inputId);
    const suffixSpan = document.getElementById(suffixId);
    if (!nameInput || !suffixSpan) return;
    const updateSuffix = () => {
        const raw = nameInput.value;
        if (!raw.trim() || containmentNameHasContainmentWord(raw)) {
            suffixSpan.style.display = 'none';
            return;
        }
        const style = window.getComputedStyle(nameInput);
        const canvas = wireContainmentNameSuffix._canvas || (wireContainmentNameSuffix._canvas = document.createElement('canvas'));
        const ctx = canvas.getContext('2d');
        ctx.font = style.font || `${style.fontSize} ${style.fontFamily}`;
        const textWidth = ctx.measureText(raw).width;
        const pad = parseFloat(style.paddingLeft) || 12;
        suffixSpan.style.left = `${pad + textWidth}px`;
        suffixSpan.textContent = ' Containment';
        suffixSpan.style.display = 'inline';
    };
    nameInput.addEventListener('input', updateSuffix);
    nameInput.addEventListener('focus', updateSuffix);
    updateSuffix();
}

const LS_LAST_BUILDING_PREFIX = 'oversight_last_building_';

function getLastBuildingId(projectId) {
    if (!projectId) return '';
    try {
        return localStorage.getItem(LS_LAST_BUILDING_PREFIX + projectId) || '';
    } catch {
        return '';
    }
}

function setLastBuildingId(projectId, buildingId) {
    if (!projectId || !buildingId) return;
    try {
        localStorage.setItem(LS_LAST_BUILDING_PREFIX + projectId, buildingId);
    } catch {
        /* ignore */
    }
}

function applyLastBuildingSelection(selectEl) {
    if (!selectEl || !currentProject?.id) return;
    const last = getLastBuildingId(currentProject.id);
    if (last && selectEl.value !== last && Array.from(selectEl.options).some(o => o.value === last)) {
        selectEl.value = last;
        // Dependent UI (e.g. the spaces list) renders in 'change' listeners,
        // which setting .value programmatically does not fire. Call this only
        // AFTER the listeners are attached.
        selectEl.dispatchEvent(new Event('change', { bubbles: true }));
    }
}

const LS_PROJECT_DETAILS_HIDDEN_PREFIX = 'oversightDesktop_pdHidden_';

function projectDetailsHiddenStorageKey() {
    return LS_PROJECT_DETAILS_HIDDEN_PREFIX + (currentProject?.id || 'default');
}

function isProjectDetailsHidden() {
    return localStorage.getItem(projectDetailsHiddenStorageKey()) === '1';
}

function setProjectDetailsHidden(hidden) {
    localStorage.setItem(projectDetailsHiddenStorageKey(), hidden ? '1' : '0');
    applyProjectDetailsVisibility();
}

function applyProjectDetailsVisibility() {
    const content = document.getElementById('project-details-content');
    const toggleBtn = document.getElementById('project-details-toggle-btn');
    const collapsedRow = document.getElementById('project-details-collapsed-actions');
    if (!content || !toggleBtn) return;

    const hidden = isProjectDetailsHidden();
    content.classList.toggle('hidden', hidden);
    toggleBtn.textContent = hidden ? 'Show' : 'Hide';

    const canFolder = !!(currentProject?.projectFolderPath && typeof window !== 'undefined' && window.electronAPI?.openFolder);
    if (collapsedRow) {
        if (hidden && canFolder) {
            collapsedRow.classList.remove('hidden');
        } else {
            collapsedRow.classList.add('hidden');
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    // Defensive: scrub any stale modal markup on initial load. Belt-and-
    // suspenders against a recurring bug where leftover modal nodes block
    // text input on the next modal that opens.
    cleanupOrphanedModals();

    // Escape always closes the topmost active modal and clears orphans.
    // Gives the inspector a recovery path if anything ever feels stuck.
    document.addEventListener('keydown', (e) => {
        if (e.key !== 'Escape') return;
        const modals = document.querySelectorAll('.modal.active');
        if (modals.length > 0) {
            dismissModal(modals[modals.length - 1]);
        } else {
            cleanupOrphanedModals();
        }
    });

    const urlParams = new URLSearchParams(window.location.search);
    const projectId = urlParams.get('id');

    if (!projectId) {
        showError('No project ID specified');
        return;
    }

    loadProject(projectId);
    setupEventListeners();
});

function setupEventListeners() {
    // The redesigned shell (js/shell.js) owns the project workspace chrome
    // (sidebar, topbar, tabs, tab-level action buttons). All button IDs
    // referenced here belonged to the legacy DOM, which no longer exists,
    // so the optional chaining short-circuits safely. Modal builders that
    // these handlers point at remain available as global functions and
    // are wired by the shell where appropriate.
}

function loadProject(id) {
    const data = localStorage.getItem(STORAGE_KEY_PREFIX + id);
    if (!data) {
        showError('Project not found');
        return;
    }
    
    try {
        currentProject = JSON.parse(data);
        // Ensure arrays exist
        if (!currentProject.buildings) currentProject.buildings = [];
        if (!currentProject.materials) currentProject.materials = [];
        if (!currentProject.containments) currentProject.containments = [];
        if (!currentProject.airSamples) currentProject.airSamples = [];
        if (!currentProject.bulkSamples) currentProject.bulkSamples = [];
        if (!currentProject.wipeSamples) currentProject.wipeSamples = [];
        migrateProjectHazardData(currentProject);
        if (!currentProject.workerRoster) currentProject.workerRoster = [];
        if (!currentProject.dailyLogs) currentProject.dailyLogs = [];
        currentProject.workerRoster = normalizeWorkerRoster(currentProject.workerRoster);
        _publishCurrentProject();
        renderProject();
    } catch (e) {
        console.error(e);
        showError('Error loading project data');
    }
}

function renderProject() {
    if (!currentProject) return;
    // The redesigned shell (js/shell.js) renders the project workspace.
    _shellRefresh();
}

function renderProjectInfo() {
    _shellRefresh();
    const container = document.getElementById('project-info');
    const card = document.getElementById('project-info-card');
    if (!container || !card) return;

    if (!card.dataset.folderHandlerSet) {
        card.dataset.folderHandlerSet = '1';
        card.addEventListener('click', async (e) => {
            const btn = e.target.closest('.open-project-folder-btn');
            if (!btn || !currentProject?.projectFolderPath) return;
            e.preventDefault();
            if (!window.electronAPI?.openFolder) return;
            const result = await window.electronAPI.openFolder(currentProject.projectFolderPath);
            if (!result?.success && result?.error) {
                showNotification(result.error || 'Folder not found or not accessible', true);
            }
        });
    }
    
    container.innerHTML = `
        <!-- Project & Site -->
        <div class="col-span-2 md:col-span-4 border-b border-gray-100 pb-4 mb-4">
            <h4 class="text-sm font-semibold text-gray-700 mb-3">Project & Site</h4>
            <div class="grid grid-cols-2 md:grid-cols-4 gap-x-6 gap-y-3">
                <div>
                    <span class="text-xs text-gray-500 block mb-0.5">Project Number</span>
                    <span class="font-medium text-gray-900">${escapeHtml(currentProject.projectNumber || '-')}</span>
                </div>
                <div>
                    <span class="text-xs text-gray-500 block mb-0.5">Site Name</span>
                    <span class="font-medium text-gray-900">${escapeHtml(currentProject.siteName || currentProject.name || '-')}</span>
                </div>
                <div class="col-span-2">
                    <span class="text-xs text-gray-500 block mb-0.5">Site Address</span>
                    <span class="font-medium text-gray-900">${escapeHtml(currentProject.siteAddress || '-')}</span>
                </div>
                ${currentProject.projectFolderPath && typeof window !== 'undefined' && window.electronAPI?.openFolder ? `
                <div class="col-span-2 md:col-span-4" style="display: flex; flex-direction: row; align-items: center; flex-wrap: nowrap; gap: 0.5rem;">
                    <span class="text-xs text-gray-500" style="flex-shrink: 0;">Project Folder:</span>
                    <button type="button" class="open-project-folder-btn text-sm text-indigo-600 hover:text-indigo-800 hover:underline font-medium" style="flex-shrink: 0; display: inline-flex; flex-direction: row; flex-wrap: nowrap; align-items: center; gap: 0.375rem; white-space: nowrap;" title="${escapeHtml(currentProject.projectFolderPath)}">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" style="flex-shrink: 0; display: inline-block; vertical-align: middle;" viewBox="0 0 20 20" fill="currentColor">
                            <path d="M3.75 3A1.75 1.75 0 002 4.75v10.5c0 .966.784 1.75 1.75 1.75h12.5A1.75 1.75 0 0018 15.25v-8.5A1.75 1.75 0 0016.25 5h-4.836a.25.25 0 01-.177-.073L9.823 3.513A1.75 1.75 0 008.586 3H3.75z"/>
                        </svg>
                        <span style="white-space: nowrap;">Open folder</span>
                    </button>
                </div>
                ` : ''}
            </div>
        </div>
        
        <!-- Contractor & Client -->
        <div class="col-span-2 md:col-span-4 grid grid-cols-2 gap-4 md:gap-6">
            <div class="border-b border-gray-100 pb-4 mb-4 md:mb-0">
                <h4 class="text-sm font-semibold text-gray-700 mb-2">Abatement Contractor</h4>
                <div class="space-y-1.5">
                    <div><span class="text-xs text-gray-500">Contractor:</span> <span class="font-medium text-gray-900">${escapeHtml(currentProject.contractor || '-')}</span></div>
                    <div><span class="text-xs text-gray-500">Foreman:</span> <span class="font-medium text-gray-900">${escapeHtml(currentProject.foremanName || '-')}</span>${currentProject.foremanPhone ? ` <span class="text-gray-500 text-sm">${escapeHtml(currentProject.foremanPhone)}</span>` : ''}</div>
                </div>
            </div>
            <div class="border-b border-gray-100 pb-4 mb-4 md:mb-0">
                <h4 class="text-sm font-semibold text-gray-700 mb-2">Site Contact</h4>
                <div class="space-y-1.5">
                    <div><span class="text-xs text-gray-500">Client:</span> <span class="font-medium text-gray-900">${escapeHtml(currentProject.clientName || '-')}</span></div>
                    <div><span class="text-xs text-gray-500">Site Contact:</span> <span class="font-medium text-gray-900">${escapeHtml(currentProject.clientContactName || '-')}</span>${currentProject.clientContactPhone ? ` <span class="text-gray-500 text-sm">${escapeHtml(currentProject.clientContactPhone)}</span>` : ''}</div>
                </div>
            </div>
        </div>
        
        <!-- Dates -->
        <div class="col-span-2 md:col-span-4">
            <div class="flex flex-wrap gap-x-6 gap-y-1 text-sm text-gray-500">
                <span><span class="text-xs">Created:</span> ${currentProject.created ? new Date(currentProject.created).toLocaleDateString() : '-'}</span>
                <span><span class="text-xs">Modified:</span> ${currentProject.lastModified ? new Date(currentProject.lastModified).toLocaleDateString() : '-'}</span>
            </div>
        </div>
    `;

    const headerFolderBtn = document.getElementById('project-details-open-folder-header');
    if (headerFolderBtn) {
        if (currentProject.projectFolderPath) {
            headerFolderBtn.title = currentProject.projectFolderPath;
        } else {
            headerFolderBtn.removeAttribute('title');
        }
    }
    applyProjectDetailsVisibility();
}

function renderBuildings() {
    _shellRefresh();
    const container = document.getElementById('project-buildings');
    if (!container) return;
    
    if (!currentProject.buildings || currentProject.buildings.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-sm">No buildings added. Add site materials first, then add buildings and spaces.</p>';
        return;
    }
    
    container.innerHTML = currentProject.buildings.map((building, bIndex) => `
        <div class="list-item-card hover-reveal-card relative" data-building-id="${building.id}">
            <div class="flex justify-between items-start mb-3 gap-3">
                <div class="flex items-center gap-3 min-w-0">
                    <div class="bg-indigo-100 text-indigo-700 rounded-lg p-2 flex-shrink-0">
                        <svg xmlns="http://www.w3.org/2000/svg" class="h-5 w-5" viewBox="0 0 20 20" fill="currentColor">
                            <path fill-rule="evenodd" d="M4 4a2 2 0 012-2h8a2 2 0 012 2v12a1 1 0 110 2H4a1 1 0 110-2V4zm3 1h2v2H7V5zm2 4H7v2h2V9zm2-4h2v2h-2V5zm2 4h-2v2h2V9z" clip-rule="evenodd" />
                        </svg>
                    </div>
                    <div class="min-w-0">
                        <h3 class="font-semibold text-lg text-gray-900">${escapeHtml(building.name)}</h3>
                        <p class="text-sm text-gray-500">${(building.spaces || []).length} space(s) · ${countMaterialsInBuilding(building)} material assignment(s)</p>
                    </div>
                </div>
                <div class="flex items-center gap-2 flex-shrink-0">
                    <div class="action-buttons flex gap-2">
                        <button class="btn btn-secondary btn-sm text-xs px-2" onclick="openEditBuildingModal('${building.id}')" title="Edit Building">
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                <path d="M13.586 3.586a2 2 0 112.828 2.828l-.793.793-2.828-2.828.793-.793zM11.379 5.793L3 14.172V17h2.828l8.38-8.379-2.83-2.828z" />
                            </svg>
                        </button>
                        <button class="btn btn-danger btn-sm text-xs px-2" onclick="deleteBuilding('${building.id}')" title="Delete">
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M9 2a1 1 0 00-.894.553L7.382 4H4a1 1 0 000 2v10a2 2 0 002 2h8a2 2 0 002-2V6a1 1 0 100-2h-3.382l-.724-1.447A1 1 0 0011 2H9zM7 8a1 1 0 012 0v6a1 1 0 11-2 0V8zm5-1a1 1 0 00-1 1v6a1 1 0 102 0V8a1 1 0 00-1-1z" clip-rule="evenodd" />
                            </svg>
                        </button>
                    </div>
                </div>
            </div>
            
            <div class="space-y-2" id="spaces-${building.id}">
                ${renderSpaces(building)}
            </div>
        </div>
    `).join('');
}

function countMaterialsInBuilding(building) {
    let count = 0;
    (building.spaces || []).forEach(space => {
        count += (space.materials || []).length;
    });
    return count;
}

function renderSpaces(building) {
    if (!building.spaces || building.spaces.length === 0) {
        return '<p class="text-gray-400 text-sm">No spaces yet. Use <span class="font-medium text-gray-600">+ Add Space</span> next to Add Building to add one.</p>';
    }
    
    return building.spaces.map(space => {
        const totalMaterialQty = (space.materials || []).reduce((sum, m) => sum + (parseFloat(m.quantity) || 0), 0);
        
        return `
            <div class="border rounded-lg p-3 bg-gray-50 hover-reveal-card relative" data-space-id="${space.id}">
                <div class="flex justify-between items-start mb-2 gap-3">
                    <div class="min-w-0">
                        <div class="flex items-center gap-2 flex-wrap">
                            <span class="bg-indigo-100 text-indigo-700 rounded px-2 py-0.5 text-sm font-medium">${escapeHtml(space.name)}</span>
                            ${space.description ? `<span class="text-xs text-gray-400">${escapeHtml(space.description)}</span>` : ''}
                        </div>
                        <span class="text-xs text-gray-500">${(space.materials || []).length} material(s) assigned</span>
                    </div>
                    <div class="action-buttons flex gap-1 flex-shrink-0">
                        <button class="btn btn-secondary btn-sm text-xs px-2" onclick="openEditSpaceModal('${building.id}', '${space.id}')" title="Edit Space & Materials">
                            Edit
                        </button>
                        <button class="text-gray-400 hover:text-red-600 p-1" onclick="deleteSpace('${building.id}', '${space.id}')" title="Delete">
                            <svg xmlns="http://www.w3.org/2000/svg" class="h-4 w-4" viewBox="0 0 20 20" fill="currentColor">
                                <path fill-rule="evenodd" d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z" clip-rule="evenodd" />
                            </svg>
                        </button>
                    </div>
                </div>
                
                ${space.materials && space.materials.length > 0 ? `
                    <div class="space-y-1">
                        ${space.materials.map(mat => `
                            <div class="flex justify-between items-center text-sm bg-white rounded px-2 py-1.5 border">
                                <span class="text-gray-700 text-xs font-medium">${escapeHtml(mat.name)}</span>
                                <span class="text-gray-500 text-xs">${mat.quantity || 0} ${displayUnit(mat.unit)}</span>
                            </div>
                        `).join('')}
                    </div>
                ` : '<p class="text-gray-400 text-xs">No materials assigned. Click Edit to assign materials.</p>'}
            </div>
        `;
    }).join('');
}

function renderMaterials() {
    _shellRefresh();
    const container = document.getElementById('project-materials');
    if (!container) return;
    
    // Enable Print button when there are bulk samples
    const printBulkBtn = document.getElementById('print-bulk-samples-btn');
    if (printBulkBtn) {
        const hasBulkSamples = (currentProject.bulkSamples || []).length > 0;
        if (hasBulkSamples) {
            printBulkBtn.removeAttribute('disabled');
        } else {
            printBulkBtn.setAttribute('disabled', 'true');
        }
    }
    
    if (!currentProject.materials || currentProject.materials.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-sm">No materials added. Add site materials first to track quantities.</p>';
        return;
    }
    
    container.innerHTML = currentProject.materials.map(material => {
        const assigned = getAssignedQuantity(material.id);
        const remaining = (material.totalQuantity || 0) - assigned;
        const isFullyAssigned = remaining <= 0 && (material.totalQuantity || 0) > 0;
        return `
            <div class="list-item-card hover-reveal-card relative cursor-pointer" data-material-id="${material.id}" ondblclick="if(!event.target.closest('button'))openBulkSampleModal('${material.id}')" title="Double-click to add bulk sample">
                <div class="flex justify-between items-start gap-3">
                    <div class="flex-1 min-w-0">
                        <span class="font-medium text-gray-800">${escapeHtml(material.name)}</span>
                        ${hazardTypeBadgeHtml(material)}
                        <div class="text-sm mt-1 space-x-3">
                            <span class="text-gray-500">Total: <strong>${material.totalQuantity || 0}</strong> ${displayUnit(material.unit, 'units')}</span>
                            <span class="text-blue-600">Assigned: <strong>${assigned}</strong></span>
                            <span class="${remaining > 0 ? 'text-amber-600' : 'text-green-600'}">Remaining: <strong>${Math.max(0, remaining)}</strong></span>
                        </div>
                        ${isFullyAssigned ? '<span class="inline-block mt-1 px-2 py-0.5 text-xs bg-green-100 text-green-700 rounded">✓ Fully Assigned</span>' : ''}
                    </div>
                    <div class="action-buttons flex gap-1 flex-shrink-0">
                        <button class="btn btn-secondary btn-sm text-xs" onclick="event.stopPropagation(); openEditMaterialModal('${material.id}')">Edit</button>
                        <button class="btn btn-danger btn-sm text-xs" onclick="event.stopPropagation(); deleteMaterial('${material.id}')">Del</button>
                    </div>
                </div>
            </div>
        `;
    }).join('');
    
}

// Calculate how much of a material has been assigned to spaces
function getAssignedQuantity(materialId) {
    let total = 0;
    const material = currentProject.materials?.find(m => m.id === materialId);
    if (!material) return 0;
    
    // Search through all buildings and spaces
    (currentProject.buildings || []).forEach(building => {
        (building.spaces || []).forEach(space => {
            (space.materials || []).forEach(sm => {
                // Match by ID or by name (for backwards compatibility)
                if (sm.materialId === materialId || sm.name === material.name) {
                    total += parseFloat(sm.quantity) || 0;
                }
            });
        });
    });
    
    return total;
}

/** Find an existing site material by name, or create one for tracking in the Materials list.
 *  hazard input is applied only when creating a new material; existing records are never changed. */
function findOrCreateSiteMaterial(name, unit = 'SF', quantityHint = 0, hazardInput = 'asbestos') {
    const trimmed = String(name || '').trim();
    if (!trimmed) return null;
    if (!currentProject.materials) currentProject.materials = [];
    const normName = trimmed.toLowerCase();
    let material = currentProject.materials.find(m => (m.name || '').trim().toLowerCase() === normName);
    if (!material) {
        material = {
            id: generateId(),
            name: trimmed,
            totalQuantity: 0,
            unit: unit || 'SF',
            friable: false,
            hazardTypes: ['asbestos'],
            hazardType: 'asbestos'
        };
        applyMaterialHazards(material, hazardInput);
        currentProject.materials.push(material);
    }
    const hint = Number(quantityHint) || 0;
    if (hint > (Number(material.totalQuantity) || 0)) {
        material.totalQuantity = hint;
    }
    return material;
}

function renderContainments() {
    _shellRefresh();
    const container = document.getElementById('oversight-project-containments');
    if (!container) return;
    
    if (!currentProject.containments || currentProject.containments.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-sm">No containments defined.</p>';
        return;
    }
    
    container.innerHTML = currentProject.containments.map(containment => {
        const spacesCount = (containment.spaces || []).length;
        const spacesList = (containment.spaces || []).slice(0, 3).map(s => escapeHtml(s.spaceName || s.name || 'Unnamed')).join(', ');
        const moreSpaces = spacesCount > 3 ? ` and ${spacesCount - 3} more` : '';
        const stage = normalizeStage(containment.stage);
        
        // Regulated area badge
        const regulatedBadge = containment.regulatedArea 
            ? '<span class="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-amber-100 text-amber-800 ml-1">Regulated</span>'
            : '';
        
        // Visual inspections summary
        const inspections = containment.visualInspections || [];
        const preStart = inspections.find(v => v.type === 'Pre-Start' && v.passed);
        const final = inspections.find(v => v.type === 'Final' && v.passed);
        let inspectionBadges = '';
        if (preStart) {
            inspectionBadges += '<span class="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700">Pre-Start ✓</span>';
        }
        if (final) {
            inspectionBadges += '<span class="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-green-100 text-green-700 ml-1">Final ✓</span>';
        }
        // Show failed inspections count
        const failedCount = inspections.filter(v => !v.passed).length;
        if (failedCount > 0) {
            inspectionBadges += `<span class="inline-flex items-center px-1.5 py-0.5 rounded text-xs font-medium bg-red-100 text-red-700 ml-1">${failedCount} Failed</span>`;
        }
        
        return `
        <div class="list-item-card hover-reveal-card relative min-h-[6rem]" data-containment-id="${containment.id}">
            <div class="flex justify-between items-stretch gap-3">
                <div class="flex-1 min-w-0">
                    <div class="flex items-center gap-2 flex-wrap mb-1">
                        <span class="font-medium text-gray-800">${escapeHtml(getContainmentDisplayName(containment.name))}</span>
                        <span class="text-sm text-gray-500">${containment.buildingName || ''}</span>
                        ${regulatedBadge}
                    </div>
                    ${spacesCount > 0 ? `
                        <div class="text-xs text-gray-600 mt-1">
                            <span class="font-medium">Spaces:</span> ${spacesList}${moreSpaces}
                        </div>
                    ` : '<div class="text-xs text-gray-400 mt-1">No spaces assigned</div>'}
                    ${inspectionBadges ? `<div class="flex items-center gap-1 flex-wrap mt-1">${inspectionBadges}</div>` : ''}
                </div>
                <div class="flex flex-col items-end justify-between gap-2 flex-shrink-0 self-stretch">
                    <span class="overview-item-stage ${getStageClass(stage)}">${stage}</span>
                    <div class="action-buttons flex gap-2">
                        <button class="btn btn-secondary btn-sm text-xs" onclick="openEditContainmentModal('${containment.id}')">Edit</button>
                        <button class="btn btn-danger btn-sm text-xs" onclick="deleteContainment('${containment.id}')">Delete</button>
                    </div>
                </div>
            </div>
        </div>
        `;
    }).join('');
}

function renderAirSamples() {
    _shellRefresh();
    const container = document.getElementById('oversight-project-air-samples');
    if (!container) return;
    
    // Enable the print button if we have samples
    const printBtn = document.getElementById('print-air-samples-btn');
    if (printBtn) {
        if (currentProject.airSamples && currentProject.airSamples.length > 0) {
            printBtn.removeAttribute('disabled');
        } else {
            printBtn.setAttribute('disabled', 'true');
        }
    }
    
    if (!currentProject.airSamples || currentProject.airSamples.length === 0) {
        container.innerHTML = '<p class="text-gray-500 text-sm col-span-full">No air samples recorded.</p>';
        return;
    }
    
    // Sort samples by ID
    const sortedSamples = [...currentProject.airSamples].sort((a, b) => 
        (a.sampleId || '').localeCompare(b.sampleId || '')
    );
    
    container.innerHTML = sortedSamples.map(sample => {
        const isCollected = !!sample.stopTime;
        const statusClass = isCollected 
            ? 'bg-green-50 text-green-700 border-green-200' 
            : 'bg-yellow-50 text-yellow-700 border-yellow-200';
        const statusText = isCollected ? 'Collected' : 'Being Collected';
        
        // Calculate time elapsed if we have start and stop times
        let timeElapsed = null;
        let samplingVolume = null;
        
        if (sample.startTime && sample.stopTime && sample.startFlowRate && sample.stopFlowRate) {
            timeElapsed = calculateTimeElapsed(sample.startTime, sample.stopTime);
            if (timeElapsed !== null) {
                samplingVolume = calculateSamplingVolume(sample.startFlowRate, sample.stopFlowRate, timeElapsed);
            }
        }
        
        const setBadge = sample.sampleSetId ? '<span class="text-xs bg-blue-100 text-blue-700 px-1.5 py-0.5 rounded font-medium">Set</span>' : '';

        return `
            <div class="list-item-card hover-reveal-card relative" data-sample-id="${sample.id}">
                <div class="flex justify-between items-start gap-3">
                    <div class="flex-1 min-w-0">
                        <div class="flex items-center gap-2">
                            <h4 class="font-bold text-gray-900">${escapeHtml(sample.sampleId || 'No ID')}</h4>
                            ${setBadge}
                        </div>
                        <p class="text-xs text-gray-500 font-medium uppercase tracking-wide mt-0.5">${sample.type || 'Ambient'}</p>
                    </div>
                    <div class="flex flex-col items-end gap-2">
                        <span class="inline-flex items-center px-2.5 py-1 rounded-full text-xs font-semibold border ${statusClass}">
                            ${statusText}
                        </span>
                        <div class="action-buttons flex gap-1">
                            <button class="btn btn-secondary btn-sm text-xs px-2 py-1" onclick="openEditAirSampleModal('${sample.id}')">Edit</button>
                            <button class="btn btn-danger btn-sm text-xs px-2 py-1" onclick="deleteAirSample('${sample.id}')">Delete</button>
                        </div>
                    </div>
                </div>
                
                <div class="grid grid-cols-2 gap-x-4 gap-y-1 text-sm mt-2">
                    <div>
                        <span class="text-gray-500 text-xs">Start:</span>
                        <span class="font-medium text-gray-800">${sample.startTime || '--:--'}</span>
                    </div>
                    <div>
                        <span class="text-gray-500 text-xs">Stop:</span>
                        <span class="font-medium text-gray-800">${sample.stopTime || '--:--'}</span>
                    </div>
                    <div>
                        <span class="text-gray-500 text-xs">Start Flow:</span>
                        <span class="font-medium text-gray-800">${sample.startFlowRate ? sample.startFlowRate + ' L/min' : '--'}</span>
                    </div>
                    <div>
                        <span class="text-gray-500 text-xs">Stop Flow:</span>
                        <span class="font-medium text-gray-800">${sample.stopFlowRate ? sample.stopFlowRate + ' L/min' : '--'}</span>
                    </div>
                    ${timeElapsed !== null ? `
                    <div>
                        <span class="text-gray-500 text-xs">Time Elapsed:</span>
                        <span class="font-medium text-gray-800">${timeElapsed} min</span>
                    </div>
                    ` : ''}
                    ${samplingVolume !== null ? `
                    <div>
                        <span class="text-gray-500 text-xs">Sampling Volume:</span>
                        <span class="font-medium text-gray-800">${samplingVolume.toFixed(2)} L</span>
                    </div>
                    ` : ''}
                </div>
                
                ${(sample.containmentName || sample.location) ? `<p class="text-xs text-gray-600 mt-2 border-t pt-2 border-gray-100"><span class="text-gray-400">Location:</span> ${escapeHtml([sample.containmentName, sample.location].filter(Boolean).join(' | '))}</p>` : ''}
                ${sample.comments ? `<p class="text-xs text-gray-500 italic mt-1">${escapeHtml(sample.comments)}</p>` : ''}
            </div>
        `;
    }).join('');
}

function calculateTimeElapsed(startTime, stopTime) {
    if (!startTime || !stopTime) return null;
    try {
        const [startH, startM] = startTime.split(':').map(Number);
        const [stopH, stopM] = stopTime.split(':').map(Number);
        const startMinutes = startH * 60 + startM;
        const stopMinutes = stopH * 60 + stopM;
        const elapsed = stopMinutes - startMinutes;
        return elapsed < 0 ? elapsed + (24 * 60) : elapsed;
    } catch (e) {
        return null;
    }
}

function calculateSamplingVolume(startFlowRate, stopFlowRate, timeElapsed) {
    if (!startFlowRate || !stopFlowRate || !timeElapsed) return null;
    const avgFlowRate = (parseFloat(startFlowRate) + parseFloat(stopFlowRate)) / 2;
    return avgFlowRate * timeElapsed;
}

// Live calculation preview for air sample modals
function updateSampleCalc(prefix) {
    const startTime = document.getElementById(`${prefix}-sample-start-time`)?.value;
    const stopTime = document.getElementById(`${prefix}-sample-stop-time`)?.value;
    const startFlow = parseFloat(document.getElementById(`${prefix}-sample-start-flow`)?.value) || 0;
    const stopFlow = parseFloat(document.getElementById(`${prefix}-sample-stop-flow`)?.value) || 0;
    
    const preview = document.getElementById(`${prefix}-sample-calc-preview`);
    const timeEl = document.getElementById(`${prefix}-sample-time-elapsed`);
    const volumeEl = document.getElementById(`${prefix}-sample-volume`);
    const avgFlowEl = document.getElementById(`${prefix}-sample-avg-flow`);
    
    if (!preview) return;
    
    // Calculate time elapsed
    const timeElapsed = calculateTimeElapsed(startTime, stopTime);
    
    if (timeElapsed !== null && timeElapsed > 0) {
        preview.classList.remove('hidden');
        
        // Time elapsed
        const hours = Math.floor(timeElapsed / 60);
        const mins = timeElapsed % 60;
        if (timeEl) {
            timeEl.textContent = hours > 0 ? `${hours}h ${mins}m (${timeElapsed} min)` : `${timeElapsed} min`;
        }
        
        // Average flow rate
        if (startFlow > 0 && stopFlow > 0) {
            const avgFlow = (startFlow + stopFlow) / 2;
            if (avgFlowEl) avgFlowEl.textContent = `${avgFlow.toFixed(2)} L/min`;
            
            // Sampling volume
            const volume = avgFlow * timeElapsed;
            if (volumeEl) volumeEl.textContent = `${volume.toFixed(2)} L`;
        } else if (startFlow > 0) {
            if (avgFlowEl) avgFlowEl.textContent = `${startFlow.toFixed(2)} L/min (start only)`;
            const volume = startFlow * timeElapsed;
            if (volumeEl) volumeEl.textContent = `~${volume.toFixed(2)} L (estimated)`;
        } else {
            if (avgFlowEl) avgFlowEl.textContent = '--';
            if (volumeEl) volumeEl.textContent = '--';
        }
    } else {
        preview.classList.add('hidden');
    }
}

function getAirSampleTypePrefix(type) {
    const normalized = String(type || '').toLowerCase();
    if (normalized === 'personal') return 'PS';
    if (normalized === 'clearance') return 'CA';
    if (normalized === 'lead') return 'AS';
    return 'AS';
}

function normalizeHazardType(value) {
    const v = String(value || '').toLowerCase();
    if (v === 'lead' || v === 'pb') return 'lead';
    return 'asbestos';
}

function getMaterialHazardTypes(material) {
    if (!material) return ['asbestos'];
    if (Array.isArray(material.hazardTypes) && material.hazardTypes.length) {
        const types = material.hazardTypes.map(normalizeHazardType);
        return [...new Set(types)];
    }
    const legacy = String(material.hazardType || 'asbestos').toLowerCase();
    if (legacy === 'both') return ['asbestos', 'lead'];
    return [normalizeHazardType(legacy)];
}

function syncMaterialHazardFields(material) {
    if (!material) return;
    const types = getMaterialHazardTypes(material);
    material.hazardTypes = types;
    material.hazardType = types.length > 1 ? 'both' : types[0];
}

function materialHasBothHazards(material) {
    const types = getMaterialHazardTypes(material);
    return types.includes('asbestos') && types.includes('lead');
}

function applyMaterialHazards(material, hazardInput) {
    if (!material) return;
    const types = Array.isArray(hazardInput)
        ? [...new Set(hazardInput.map(normalizeHazardType))]
        : [normalizeHazardType(hazardInput)];
    material.hazardTypes = types.length ? types : ['asbestos'];
    syncMaterialHazardFields(material);
}

function getBulkSampleHazardType(sample, material) {
    if (sample?.hazardType) return normalizeHazardType(sample.hazardType);
    const types = getMaterialHazardTypes(material);
    return types[0] || 'asbestos';
}

function isLeadHazard(hazardType) {
    return normalizeHazardType(hazardType) === 'lead';
}

function getAirSampleHazardType(sample) {
    if (!sample) return 'asbestos';
    if (sample.hazardType) return normalizeHazardType(sample.hazardType);
    if (String(sample.type || '').toLowerCase() === 'lead') return 'lead';
    const id = sample.sampleId || '';
    if (/-Pb-(AS|PS|CA)\d+$/i.test(id)) return 'lead';
    return 'asbestos';
}

function resolveSiteMaterialHazard(materialId, materialName, sampleHazardType = '') {
    if (sampleHazardType) return normalizeHazardType(sampleHazardType);
    const materials = currentProject?.materials || [];
    let material = null;
    if (materialId) material = materials.find(m => m.id === materialId) || null;
    if (!material && materialName) {
        const norm = (materialName || '').trim().toLowerCase();
        material = materials.find(m => (m.name || '').trim().toLowerCase() === norm) || null;
    }
    const types = getMaterialHazardTypes(material);
    return types[0] || 'asbestos';
}

function getProjectHazardSummary(project) {
    const p = project || currentProject;
    const materials = p?.materials || [];
    const hasAsbestos = materials.some(m => getMaterialHazardTypes(m).includes('asbestos'));
    const hasLead = materials.some(m => getMaterialHazardTypes(m).includes('lead'));
    return {
        hasAsbestos,
        hasLead,
        onlyAsbestos: hasAsbestos && !hasLead,
        onlyLead: hasLead && !hasAsbestos,
        both: hasAsbestos && hasLead
    };
}

function getContainmentMaterialHazards(containment) {
    let hasAsbestos = false;
    let hasLead = false;
    const seen = new Set();
    const consider = (materialId, name) => {
        const key = materialId || (name || '').trim().toLowerCase();
        if (!key || seen.has(key)) return;
        seen.add(key);
        getMaterialHazardTypes(
            (currentProject?.materials || []).find(m => m.id === materialId)
            || (currentProject?.materials || []).find(m => (m.name || '').trim().toLowerCase() === (name || '').trim().toLowerCase())
        ).forEach(ht => {
            if (ht === 'lead') hasLead = true;
            else hasAsbestos = true;
        });
    };
    (containment?.materials || []).forEach(m => consider(m.materialId, m.materialName || m.name));
    (containment?.spaces || []).forEach(sp => {
        (sp.materials || []).forEach(m => consider(m.materialId, m.name || m.materialName));
    });
    return { hasAsbestos, hasLead };
}

function formatAirSampleSequence(num) {
    const n = Math.max(1, parseInt(num, 10) || 1);
    return n < 100 ? String(n).padStart(2, '0') : String(n);
}

function buildAirSampleIdPrefix(sampleType, hazardType = 'asbestos') {
    const projectNum = currentProject?.projectNumber || 'PJ';
    const typePrefix = getAirSampleTypePrefix(sampleType);
    if (isLeadHazard(hazardType)) return `${projectNum}-Pb-${typePrefix}`;
    return `${projectNum}-${typePrefix}`;
}

function getNextAirSampleId(sampleType, hazardType = 'asbestos', currentSampleId = null) {
    const prefix = buildAirSampleIdPrefix(sampleType, hazardType);
    let nextNum = 1;
    const escaped = prefix.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^${escaped}(\\d+)$`, 'i');
    (currentProject?.airSamples || []).forEach(sample => {
        const id = sample.sampleId || '';
        if (currentSampleId && id === currentSampleId) return;
        const match = id.match(re);
        if (match) nextNum = Math.max(nextNum, parseInt(match[1], 10) + 1);
    });
    return `${prefix}${formatAirSampleSequence(nextNum)}`;
}

function isAutoAirSampleId(value) {
    const projectNum = currentProject?.projectNumber || 'PJ';
    const escapedProject = projectNum.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`^${escapedProject}(-Pb)?-(AS|PS|CA)\\d{2,}$`, 'i').test(String(value || ''));
}

function parseAirSampleIdSuffix(sampleId, sampleType, hazardType = 'asbestos') {
    const typePrefix = getAirSampleTypePrefix(sampleType);
    const id = String(sampleId || '').trim();
    const leadMatch = id.match(new RegExp(`-Pb-${typePrefix}(\\d+)$`, 'i'));
    if (leadMatch && isLeadHazard(hazardType)) return formatAirSampleSequence(parseInt(leadMatch[1], 10));
    const asbMatch = id.match(new RegExp(`-${typePrefix}(\\d+)$`, 'i'));
    if (asbMatch && !isLeadHazard(hazardType)) return formatAirSampleSequence(parseInt(asbMatch[1], 10));
    if (/^\d+$/.test(id)) return formatAirSampleSequence(parseInt(id, 10));
    return getNextAirSampleId(sampleType, hazardType).slice(buildAirSampleIdPrefix(sampleType, hazardType).length);
}

function buildAirSampleIdFromSuffix(sampleType, suffixInput, hazardType = 'asbestos') {
    const prefix = buildAirSampleIdPrefix(sampleType, hazardType);
    const digits = String(suffixInput || '').replace(/\D/g, '');
    const num = parseInt(digits, 10) || 1;
    return `${prefix}${formatAirSampleSequence(num)}`;
}

function syncAirSampleIdsForProjectNumber(oldProjectNumber, newProjectNumber) {
    if (!oldProjectNumber || !newProjectNumber || oldProjectNumber === newProjectNumber) return;
    const escapedOld = oldProjectNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const patterns = [
        new RegExp(`^(${escapedOld})-Pb-(AS|PS|CA)(\\d+)$`, 'i'),
        new RegExp(`^(${escapedOld})-(AS|PS|CA)(\\d+)$`, 'i'),
        new RegExp(`^(${escapedOld})-(\\d{2})Pb$`, 'i')
    ];
    (currentProject.airSamples || []).forEach(sample => {
        const id = sample.sampleId || '';
        let m = id.match(patterns[0]);
        if (m) { sample.sampleId = `${newProjectNumber}-Pb-${m[2].toUpperCase()}${m[3]}`; return; }
        m = id.match(patterns[1]);
        if (m) { sample.sampleId = `${newProjectNumber}-${m[2].toUpperCase()}${m[3]}`; return; }
        m = id.match(patterns[2]);
        if (m) {
            sample.hazardType = 'lead';
            if (sample.type === 'Lead' || sample.type === 'Area') sample.type = 'Ambient';
            sample.sampleId = getNextAirSampleId(sample.type || 'Ambient', 'lead');
        }
    });
}

function buildAirSampleIdFieldHtml(prefixSpanId, suffixInputId, sampleType, hazardType, sampleId, compact) {
    const prefix = buildAirSampleIdPrefix(sampleType, hazardType);
    const suffix = parseAirSampleIdSuffix(sampleId, sampleType, hazardType);
    const inputStyle = compact
        ? 'padding:0.3rem 0.5rem; font-size:0.875rem; width:3.25rem;'
        : 'padding:0.75rem; width:3.5rem;';
    return `<div class="flex items-center gap-1" style="flex-wrap:nowrap;">
        <span id="${prefixSpanId}" class="font-mono text-gray-600 whitespace-nowrap${compact ? ' text-xs' : ' text-sm'}">${escapeHtml(prefix)}</span>
        <input type="text" id="${suffixInputId}" class="border rounded font-mono" style="${inputStyle}" value="${escapeHtml(suffix)}" maxlength="4" inputmode="numeric" aria-label="Sample number">
    </div>`;
}

function renderAirSampleIdField(container, sampleType, hazardType, sampleId, compact, prefixSpanId, suffixInputId) {
    if (!container) return;
    const ht = normalizeHazardType(hazardType);
    const suggested = sampleId || getNextAirSampleId(sampleType, ht);
    container.innerHTML = buildAirSampleIdFieldHtml(prefixSpanId, suffixInputId, sampleType, ht, suggested, compact);
}

function resolveAirSampleIdFromForm(sampleType, hazardType, suffixValue) {
    return buildAirSampleIdFromSuffix(sampleType, suffixValue, hazardType);
}

function wireAirSampleIdTypeChange(modal, typeSelectId, hazardSelectId, containerId, prefixSpanId, suffixInputId, options = {}) {
    const { currentSampleId = null, autoSuggestOnTypeChange = !currentSampleId, compact = false } = typeof options === 'string'
        ? { currentSampleId: options }
        : options;
    const typeSelect = modal.querySelector(`#${typeSelectId}`);
    const hazardSelect = hazardSelectId ? modal.querySelector(`#${hazardSelectId}`) : null;
    const container = modal.querySelector(`#${containerId}`);
    const getHazardType = () => normalizeHazardType(hazardSelect?.value || 'asbestos');
    const refreshIdField = () => {
        const sampleType = typeSelect?.value || 'Ambient';
        const hazardType = getHazardType();
        let suggestedId = currentSampleId;
        if (autoSuggestOnTypeChange || !suggestedId) {
            suggestedId = getNextAirSampleId(sampleType, hazardType, currentSampleId || '');
        }
        renderAirSampleIdField(container, sampleType, hazardType, suggestedId, compact, prefixSpanId, suffixInputId);
    };
    typeSelect?.addEventListener('change', refreshIdField);
    hazardSelect?.addEventListener('change', () => {
        if (autoSuggestOnTypeChange) refreshIdField();
        else renderAirSampleIdField(container, typeSelect?.value || 'Ambient', getHazardType(), currentSampleId, compact, prefixSpanId, suffixInputId);
    });
    refreshIdField();
}

function buildChainOfCustodyTemplateData(formData) {
    const labAccountNumber = formData.labNumber || '';
    const laboratoryName = formData.lab || '';
    return {
        labNumber: labAccountNumber,
        lab: laboratoryName,
        Bill: labAccountNumber,
        Bill2: labAccountNumber,
        Laboratory: laboratoryName
    };
}

function normalizeDocxZipPaths(zip) {
    if (!zip || !zip.files) return;
    Object.keys(zip.files).forEach(path => {
        if (!path.includes('\\')) return;
        const normalized = path.replace(/\\/g, '/');
        if (normalized === path) return;
        // Access zip.files[path] directly — zip.file() may normalize the argument
        // to forward slashes before lookup, causing it to miss backslash-keyed entries.
        const fileObj = zip.files[path];
        if (!fileObj) return;
        if (!zip.files[normalized]) {
            // Binary-safe copy: asText() on media (e.g. word\media\image1.jpeg) throws in browser.
            const content = typeof fileObj.asUint8Array === 'function'
                ? fileObj.asUint8Array()
                : fileObj.asBinary();
            zip.file(normalized, content, { binary: true });
        }
        delete zip.files[path];
    });
}

function isDocxPlaceholderPart(path) {
    return /^word[\\/](document|header\d+|footer\d+)\.xml$/i.test(path);
}

function repairDocxPlaceholderXml(xml) {
    // Merged runs keep the FIRST original run's properties (font, size, bold,
    // ...) so repaired placeholders render with the template's formatting
    // instead of the document default. The Arial fallback only applies when
    // the original run had no properties at all.
    const fallbackRPr = '<w:rPr><w:rFonts w:ascii="Arial" w:hAnsi="Arial" w:cs="Arial"/></w:rPr>';
    const mergedRun = (tag, rPrXml) => `<w:r>${rPrXml || fallbackRPr}<w:t>${tag}</w:t></w:r>`;
    const rPr = String.raw`(?:<w:rPr(?:\s[^>]*)?>(?:[^<]|<(?!\/w:rPr>))*<\/w:rPr>)?`;
    const run = String.raw`<w:r\b(?:\s[^>]*)?>${rPr}<w:t(?:\s[^>]*)?>`;
    const runCap = String.raw`<w:r\b(?:\s[^>]*)?>(${rPr})<w:t(?:\s[^>]*)?>`;
    const runEnd = String.raw`<\/w:t><\/w:r>`;
    const proof = String.raw`\s*(?:<w:proofErr[^>]*\/?>\s*)*`;
    xml = xml.replace(
        new RegExp(`${runCap}\\{\\{${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}\\}\\}${runEnd}`, 'g'),
        (_m, rPr1, tagName) => mergedRun(`{${tagName.trim()}}`, rPr1)
    );
    xml = xml.replace(
        /(<w:r\b(?:\s[^>]*)?>)((?:<w:rPr(?:\s[^>]*)?>(?:[^<]|<(?!\/w:rPr>))*<\/w:rPr>)?)<w:t(?:\s[^>]*)?>\{([#\/]?[\w.]+)\}([^<{}]+)<\/w:t><\/w:r>/g,
        (_m, rOpen, rPr1, tag, trailing) => `${rOpen}${rPr1}<w:t>{${tag}}</w:t></w:r>${mergedRun(trailing, rPr1)}`
    );
    xml = xml.replace(
        /(<w:r\b(?:\s[^>]*)?>)((?:<w:rPr(?:\s[^>]*)?>(?:[^<]|<(?!\/w:rPr>))*<\/w:rPr>)?)<w:t(?:\s[^>]*)?>\} \{<\/w:t><\/w:r>/g,
        (_m, rOpen, rPr1) => `${rOpen}${rPr1}<w:t>}</w:t></w:r>${mergedRun('{', rPr1)}`
    );
    xml = xml.replace(
        new RegExp(`${runCap}\\{\\/${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}\\}${runEnd}`, 'g'),
        (_m, rPr1, tagName) => mergedRun(`{/${tagName.trim()}}`, rPr1)
    );
    // {#name} / {/name} split as "{#" + "name}" (common Word grammar-check split)
    xml = xml.replace(
        new RegExp(`${runCap}\\{([#\\/])${runEnd}${proof}${run}([^<{}]+)\\}${runEnd}`, 'g'),
        (_m, rPr1, prefix, tagName) => {
            const name = String(tagName || '').trim();
            if (!/^[\w.]+$/.test(name)) return _m;
            return mergedRun(`{${prefix}${name}}`, rPr1);
        }
    );
    // "{#" + a + b + "c}{trailing}" (e.g. logEntries split around a capital letter)
    xml = xml.replace(
        new RegExp(`${runCap}\\{([#\\/])${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}([^<{}]+)\\}([^<]*)${runEnd}`, 'g'),
        (_m, rPr1, prefix, part1, part2, part3, trailing) => {
            const name = `${part1}${part2}${part3}`.trim();
            if (!/^[\w.]+$/.test(name)) return _m;
            const tagRun = mergedRun(`{${prefix}${name}}`, rPr1);
            const rest = String(trailing || '');
            return rest ? `${tagRun}${mergedRun(rest, rPr1)}` : tagRun;
        }
    );
    xml = xml.replace(
        new RegExp(`${runCap}\\{${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}\\}${runEnd}`, 'g'),
        (_m, rPr1, part1, part2) => {
            const name = (part1 + part2).trim();
            if (!/^[\w#/.]+$/.test(name)) return _m;
            return mergedRun(`{${name}}`, rPr1);
        }
    );
    xml = xml.replace(
        new RegExp(`${runCap}\\{${runEnd}${proof}${run}([^<{}]+)${runEnd}${proof}${run}\\}${runEnd}`, 'g'),
        (_m, rPr1, tagName) => {
            const name = tagName.trim();
            if (!/^[\w#/.]+$/.test(name)) return _m;
            return mergedRun(`{${name}}`, rPr1);
        }
    );
    return xml;
}

function repairDocxPlaceholderTags(zip) {
    if (!zip || typeof zip.file !== 'function') return;
    normalizeDocxZipPaths(zip);
    Object.keys(zip.files).forEach(path => {
        if (!isDocxPlaceholderPart(path)) return;
        const file = zip.file(path);
        if (!file) return;
        const original = file.asText();
        const xml = repairDocxPlaceholderXml(original);
        if (xml !== original) zip.file(path, xml);
    });
}

const WORKER_ROSTER_EXPIRED_DATE_FIELDS = [
    'aheraExpired', 'medicalExpired', 'respiratorExpired', 'leadExpired', 'leadMedExpired'
];

function collectWorkerRosterExpiredDates(rosterRows) {
    const dates = new Set();
    (rosterRows || []).forEach(row => {
        WORKER_ROSTER_EXPIRED_DATE_FIELDS.forEach(field => {
            const value = row && row[field];
            if (value && String(value).trim()) dates.add(String(value).trim());
        });
    });
    return dates;
}

function colorDocxRunTextRed(xml, text) {
    if (!xml || !text) return xml;
    const escaped = text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const textTag = `<w:t(?:\\s[^>]*)?>${escaped}</w:t>`;
    xml = xml.replace(
        new RegExp(`(<w:r(?:\\s[^>]*)?>\\s*<w:rPr(?:\\s[^>]*)?>)([\\s\\S]*?)(</w:rPr>\\s*${textTag}</w:r>)`, 'g'),
        (match, open, inner, close) => {
            if (/w:color w:val="(?:EE0000|FF0000)"/.test(inner)) return match;
            return `${open}${inner}<w:color w:val="EE0000"/>${close}`;
        }
    );
    xml = xml.replace(
        new RegExp(`(<w:r(?:\\s[^>]*)?>)\\s*${textTag}</w:r>`, 'g'),
        `<w:r><w:rPr><w:color w:val="EE0000"/></w:rPr><w:t>${text}</w:t></w:r>`
    );
    return xml;
}

function applyWorkerRosterExpiredRed(zip, rosterRows) {
    if (!zip || typeof zip.file !== 'function') return;
    const expiredDates = collectWorkerRosterExpiredDates(rosterRows);
    if (expiredDates.size === 0) return;
    Object.keys(zip.files).forEach(path => {
        if (!isDocxPlaceholderPart(path)) return;
        const file = zip.file(path);
        if (!file) return;
        let xml = file.asText();
        let changed = false;
        expiredDates.forEach(dateStr => {
            const next = colorDocxRunTextRed(xml, dateStr);
            if (next !== xml) {
                xml = next;
                changed = true;
            }
        });
        if (changed) zip.file(path, xml);
    });
}

const LEAD_ANALYSIS_OPTIONS = [
    'Flame AA',
    'ICP',
    'ICP M/S'
];

const LEAD_ANALYSIS_ALIASES = {
    'Lead by NIOSH 7300 (ICP)': 'ICP',
    'Lead by NIOSH 7303 (ICP-MS)': 'ICP M/S',
    'Lead by NIOSH 7082 (Flame AAS)': 'Flame AA',
    'Lead by Flame AAS NIOSH 7082': 'Flame AA'
};

function normalizeLeadAnalysisType(value) {
    const raw = String(value || '').trim();
    if (LEAD_ANALYSIS_ALIASES[raw]) return LEAD_ANALYSIS_ALIASES[raw];
    return LEAD_ANALYSIS_OPTIONS.includes(raw) ? raw : LEAD_ANALYSIS_OPTIONS[0];
}

const ASBESTOS_BULK_ANALYSIS_OPTIONS = [
    'PLM - Standard',
    'PCM: NIOSH 7400',
    'TEM: NIOSH 7402'
];

function defaultBulkAnalysisType(hazardType) {
    return isLeadHazard(hazardType) ? LEAD_ANALYSIS_OPTIONS[0] : ASBESTOS_BULK_ANALYSIS_OPTIONS[0];
}

function buildAsbestosBulkAnalysisOptionsHtml(selectedValue) {
    return ASBESTOS_BULK_ANALYSIS_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}"${opt === selectedValue ? ' selected' : ''}>${escapeHtml(opt)}</option>`
    ).join('');
}

function migrateProjectHazardData(project) {
    if (!project) return;
    (project.materials || []).forEach(m => {
        syncMaterialHazardFields(m);
    });
    (project.bulkSamples || []).forEach(s => {
        if (!s.hazardType && s.materialId) {
            const mat = (project.materials || []).find(m => m.id === s.materialId);
            const types = getMaterialHazardTypes(mat);
            if (types.length === 1) s.hazardType = types[0];
        }
        if (s.hazardType && !s.analysisType) {
            s.analysisType = defaultBulkAnalysisType(s.hazardType);
        }
    });
    (project.airSamples || []).forEach(s => {
        if (String(s.type || '').toLowerCase() === 'lead') {
            s.hazardType = 'lead';
            s.type = 'Ambient';
        } else if (!s.hazardType) {
            const id = s.sampleId || '';
            s.hazardType = /-Pb-(AS|PS|CA)\d+$/i.test(id) ? 'lead' : 'asbestos';
        }
        // "Area" samples were renamed to "Ambient" — migrate stored data.
        if (String(s.type || '').toLowerCase() === 'area') s.type = 'Ambient';
    });
    (project.wipeSamples || []).forEach(s => {
        if (s.type === 'Pre-Abatement') s.type = 'Pre-Start Wipe Sample';
    });
}

function hazardTypesLabel(materialOrTypes) {
    const types = Array.isArray(materialOrTypes)
        ? materialOrTypes.map(normalizeHazardType)
        : getMaterialHazardTypes(materialOrTypes);
    const hasAsb = types.includes('asbestos');
    const hasPb = types.includes('lead');
    if (hasAsb && hasPb) return 'Asb+Pb';
    if (hasPb) return 'Pb';
    return 'Asb';
}

function hazardTypeLabel(hazardTypeOrMaterial) {
    if (hazardTypeOrMaterial && typeof hazardTypeOrMaterial === 'object') {
        return hazardTypesLabel(hazardTypeOrMaterial);
    }
    const v = String(hazardTypeOrMaterial || '').toLowerCase();
    if (v === 'both') return 'Asb+Pb';
    return isLeadHazard(hazardTypeOrMaterial) ? 'Pb' : 'Asb';
}

function hazardTypeBadgeHtml(hazardTypeOrMaterial) {
    const types = (hazardTypeOrMaterial && typeof hazardTypeOrMaterial === 'object')
        ? getMaterialHazardTypes(hazardTypeOrMaterial)
        : (String(hazardTypeOrMaterial || '').toLowerCase() === 'both'
            ? ['asbestos', 'lead']
            : [normalizeHazardType(hazardTypeOrMaterial)]);
    return types.map(ht => {
        const label = ht === 'lead' ? 'Pb' : 'Asb';
        const cls = ht === 'lead' ? 'bg-orange-100 text-orange-800' : 'bg-yellow-100 text-yellow-800';
        return `<span class="ml-1 px-2 py-0.5 text-xs ${cls} rounded">${label}</span>`;
    }).join('');
}

function buildMaterialHazardSelectorHtml(namePrefix, selected = 'asbestos') {
    const types = Array.isArray(selected) ? selected.map(normalizeHazardType) : getMaterialHazardTypes({ hazardType: selected });
    const hasAsb = types.includes('asbestos');
    const hasPb = types.includes('lead');
    return `<div class="material-hazard-field">
        <label class="block text-sm font-medium text-gray-700 mb-1">Hazards *</label>
        <p class="text-xs text-gray-500 mb-2">Select one or both. If both are selected, choose Asbestos or Lead when adding each sample.</p>
        <div class="material-hazard-options">
            ${buildModalCheckboxRow(
                `${namePrefix}-hazard-asb`,
                `${namePrefix}-hazard-checkbox`,
                `data-hazard="asbestos"${hasAsb ? ' checked' : ''}`,
                '<span class="modal-check-title">Asbestos (ASB)</span><span class="modal-check-subtitle">Asbestos-containing material</span>',
                'material-hazard-option'
            )}
            ${buildModalCheckboxRow(
                `${namePrefix}-hazard-pb`,
                `${namePrefix}-hazard-checkbox`,
                `data-hazard="lead"${hasPb ? ' checked' : ''}`,
                '<span class="modal-check-title">Lead (Pb)</span><span class="modal-check-subtitle">Lead-containing material</span>',
                'material-hazard-option'
            )}
        </div>
    </div>`;
}

function readMaterialHazardsFromForm(namePrefix) {
    const types = [];
    document.querySelectorAll(`#${namePrefix}-hazard-asb, #${namePrefix}-hazard-pb`).forEach(el => {
        if (!el.checked) return;
        types.push(normalizeHazardType(el.dataset.hazard));
    });
    return types.length ? [...new Set(types)] : ['asbestos'];
}

function buildSampleHazardSelectorHtml(idPrefix, allowedTypes, selected = '') {
    const types = (allowedTypes || []).map(normalizeHazardType);
    if (types.length <= 1) return '';
    const defaultVal = selected ? normalizeHazardType(selected) : '';
    return `<div>
        <label class="block text-sm font-medium text-gray-700 mb-1" for="${idPrefix}-hazard">Sample hazard *</label>
        <p class="text-xs text-gray-500 mb-2">This material contains both asbestos and lead. Choose which hazard this sample is for — it sets the analysis method.</p>
        <select id="${idPrefix}-hazard" class="w-full p-3 border rounded-lg bg-white">
            ${!defaultVal ? '<option value="" selected>— Select Asbestos or Lead —</option>' : ''}
            ${types.includes('asbestos') ? `<option value="asbestos" ${defaultVal === 'asbestos' ? 'selected' : ''}>Asbestos (PLM / PCM / TEM)</option>` : ''}
            ${types.includes('lead') ? `<option value="lead" ${defaultVal === 'lead' ? 'selected' : ''}>Lead (Flame AA / ICP / ICP M/S)</option>` : ''}
        </select>
    </div>`;
}

function readSampleHazardFromForm(idPrefix, allowedTypes) {
    const types = (allowedTypes || []).map(normalizeHazardType);
    if (types.length <= 1) return types[0] || 'asbestos';
    const raw = document.getElementById(`${idPrefix}-hazard`)?.value || '';
    const chosen = normalizeHazardType(raw);
    return types.includes(chosen) ? chosen : '';
}

function buildBulkAnalysisSelectHtml(samples, material, selectedValue = '') {
    const hazards = [...new Set((samples || []).map(s => getBulkSampleHazardType(s, material)))];
    if (hazards.length === 1 && isLeadHazard(hazards[0])) {
        return buildLeadAnalysisOptionsHtml(selectedValue || LEAD_ANALYSIS_OPTIONS[0]);
    }
    return buildAsbestosBulkAnalysisOptionsHtml(selectedValue || ASBESTOS_BULK_ANALYSIS_OPTIONS[0]);
}

function updateBulkPrintAnalysisOptions(samples, material, selectedValue = '') {
    const select = document.getElementById('print-bulk-analysis');
    const note = document.getElementById('print-bulk-analysis-note');
    if (!select) return;
    const hazards = [...new Set((samples || []).map(s => getBulkSampleHazardType(s, material)))];
    const prev = selectedValue || select.value;
    if (hazards.length > 1) {
        select.innerHTML = '<option value="">— Select samples with the same hazard —</option>';
        select.disabled = true;
        if (note) note.textContent = 'Selected samples include both asbestos and lead. Print asbestos and lead samples separately.';
        return;
    }
    select.disabled = false;
    select.innerHTML = buildBulkAnalysisSelectHtml(samples, material, prev);
        if (note) {
        note.textContent = isLeadHazard(hazards[0])
            ? 'Lead samples: choose Flame AA, ICP, or ICP M/S.'
            : 'Asbestos samples use PLM / PCM / TEM analysis methods.';
    }
}

const NEW_MATERIAL_SELECT_VALUE = '__new__';

function buildMaterialUnitOptionsHtml(selectedUnit = 'SF') {
    const units = [
        { value: 'SF', label: 'ft\u00b2' },
        { value: 'LF', label: 'LF' },
        { value: 'EA', label: 'EA' },
        { value: 'CF', label: 'ft\u00b3' }
    ];
    return units.map(u =>
        `<option value="${u.value}" ${selectedUnit === u.value ? 'selected' : ''}>${u.label}</option>`
    ).join('');
}

function buildMaterialQtyUnitRowHtml({ qtyId, unitId, qtyLabel = 'Total Quantity', qtyValue = '', selectedUnit = 'SF' }) {
    const valueAttr = qtyValue === '' || qtyValue == null ? '' : ` value="${escapeHtml(String(qtyValue))}"`;
    return `<div class="material-qty-unit-row">
        <div class="material-qty-field">
            <label class="block text-sm font-medium text-gray-700 mb-1" for="${qtyId}">${escapeHtml(qtyLabel)}</label>
            <input type="number" id="${qtyId}" class="w-full p-3 border rounded-lg" placeholder="0"${valueAttr}>
        </div>
        <div class="material-unit-field">
            <label class="block text-sm font-medium text-gray-700 mb-1" for="${unitId}">Unit</label>
            <select id="${unitId}" class="w-full p-3 border rounded-lg bg-white">
                ${buildMaterialUnitOptionsHtml(selectedUnit)}
            </select>
        </div>
    </div>`;
}

function buildSiteMaterialSelectOptionsHtml(materials, { newLabel = 'New Site Material', selectedId = null } = {}) {
    const list = materials || [];
    const newSelected = !selectedId || selectedId === NEW_MATERIAL_SELECT_VALUE;
    const options = list.map(m => {
        const hazard = hazardTypeLabel(m);
        const selected = !newSelected && m.id === selectedId ? ' selected' : '';
        return `<option value="${escapeHtml(m.id)}"${selected}>${escapeHtml(m.name)} · ${hazard} (${displayUnit(m.unit, 'units')})</option>`;
    });
    options.push(`<option value="${NEW_MATERIAL_SELECT_VALUE}"${newSelected ? ' selected' : ''}>${escapeHtml(newLabel)}</option>`);
    return options.join('');
}

function setMaterialHazardCheckboxes(namePrefix, hazardInput) {
    const types = Array.isArray(hazardInput) ? hazardInput.map(normalizeHazardType) : getMaterialHazardTypes({ hazardType: hazardInput });
    const asb = document.getElementById(`${namePrefix}-hazard-asb`);
    const pb = document.getElementById(`${namePrefix}-hazard-pb`);
    if (asb) asb.checked = types.includes('asbestos');
    if (pb) pb.checked = types.includes('lead');
}

/**
 * Toggle the conditional name field when a material select switches between
 * an existing site material and the New sentinel. Optionally sync qty/unit/hazard
 * from the selected site material and hide a hazard block for existing picks.
 */
function wireMaterialSelectToggle(modal, {
    selectId,
    nameWrapId,
    nameInputId = null,
    hazardWrapId = null,
    hazardPrefix = null,
    quantityId = null,
    unitId = null,
    syncExistingFields = true
} = {}) {
    const select = modal.querySelector(`#${selectId}`);
    const nameWrap = modal.querySelector(`#${nameWrapId}`);
    if (!select || !nameWrap) return;

    const apply = () => {
        const isNew = select.value === NEW_MATERIAL_SELECT_VALUE || !select.value;
        nameWrap.style.display = isNew ? '' : 'none';
        if (hazardWrapId) {
            const hazardWrap = modal.querySelector(`#${hazardWrapId}`);
            if (hazardWrap) hazardWrap.style.display = isNew ? '' : 'none';
        }
        if (!isNew && syncExistingFields) {
            const material = (currentProject.materials || []).find(m => m.id === select.value);
            if (material) {
                if (quantityId) {
                    const qtyInput = modal.querySelector(`#${quantityId}`);
                    if (qtyInput) qtyInput.value = material.totalQuantity ?? 0;
                }
                if (unitId) {
                    const unitSelect = modal.querySelector(`#${unitId}`);
                    if (unitSelect) unitSelect.value = material.unit || 'SF';
                }
                if (hazardPrefix) setMaterialHazardCheckboxes(hazardPrefix, getMaterialHazardTypes(material));
            }
        } else if (isNew && nameInputId) {
            const nameInput = modal.querySelector(`#${nameInputId}`);
            // After createModal's initial focus (50ms), prefer the name field when New is selected.
            if (nameInput) setTimeout(() => nameInput.focus(), 80);
        }
    };

    select.addEventListener('change', apply);
    apply();
}

function buildAirSampleHazardSelectorHtml(idPrefix, project, selected = '') {
    const summary = getProjectHazardSummary(project);
    let defaultVal = selected ? normalizeHazardType(selected) : '';
    if (!defaultVal) {
        if (summary.onlyAsbestos) defaultVal = 'asbestos';
        else if (summary.onlyLead) defaultVal = 'lead';
    }
    const needsChoice = summary.both && !selected;
    const isCompact = idPrefix.startsWith('edit');
    const selectStyle = isCompact ? ' style="padding:0.3rem 0.5rem; font-size:0.875rem;"' : '';
    const selectCls = isCompact ? 'w-full border rounded bg-white' : 'w-full p-3 border rounded-lg bg-white';
    return `<div>
        <label class="block ${isCompact ? 'text-xs' : 'text-sm'} font-medium text-gray-700" style="margin-bottom:${isCompact ? '2px' : '4px'};">Hazard *</label>
        <select id="${idPrefix}-hazard" class="${selectCls}"${selectStyle}>
            ${needsChoice ? '<option value="" selected>— Select —</option>' : ''}
            <option value="asbestos" ${defaultVal === 'asbestos' ? 'selected' : ''}>Asb</option>
            <option value="lead" ${defaultVal === 'lead' ? 'selected' : ''}>Pb</option>
        </select>
    </div>`;
}

function isWashoeClient(name) {
    const n = (name || '').trim().toLowerCase();
    return ['washoe county school district', 'washoe county sd', 'washoe csd'].includes(n);
}

function getNextWipeSampleId() {
    const projectNum = currentProject?.projectNumber || 'PJ';
    const prefix = `${projectNum}-W`;
    let nextNum = 1;
    (currentProject?.wipeSamples || []).forEach(s => {
        const id = s.sampleId || '';
        if (!id.startsWith(prefix)) return;
        const part = id.slice(prefix.length);
        if (/^\d+$/.test(part)) nextNum = Math.max(nextNum, parseInt(part, 10) + 1);
    });
    return `${prefix}${String(nextNum).padStart(2, '0')}`;
}

function formatWipeSampleTypeForCoc(type) {
    const value = String(type || '').trim();
    if (!value) return 'Wipe';
    if (/clearance/i.test(value)) return 'Clearance';
    if (/pre[-\s]?start/i.test(value) || /pre[-\s]?abatement/i.test(value)) return 'Pre-Start';
    return value;
}

function resolveWipeContainmentName(sample, project) {
    const raw = sample.containmentName
        || (sample.containmentId && (project.containments || []).find(c => c.id === sample.containmentId)?.name)
        || '';
    return raw ? getContainmentDisplayName(raw) : '';
}

function syncWipeSampleIdsForProjectNumber(oldProjectNumber, newProjectNumber) {
    if (!oldProjectNumber || !newProjectNumber || oldProjectNumber === newProjectNumber) return;
    const escapedOld = oldProjectNumber.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`^${escapedOld}-W(\\d{2})$`, 'i');
    (currentProject.wipeSamples || []).forEach(sample => {
        const id = sample.sampleId || '';
        const match = id.match(re);
        if (match) sample.sampleId = `${newProjectNumber}-W${match[1]}`;
    });
}

function getWipeContextFromContainment(containment) {
    const buildingName = containment?.buildingName || '';
    const spaceName = (containment?.spaces || [])
        .map(s => s.spaceName || s.name || '')
        .filter(Boolean)
        .join(', ');
    return { buildingName, spaceName };
}

function buildLeadAnalysisOptionsHtml(selectedValue) {
    const normalized = normalizeLeadAnalysisType(selectedValue);
    return LEAD_ANALYSIS_OPTIONS.map(opt =>
        `<option value="${escapeHtml(opt)}"${opt === normalized ? ' selected' : ''}>${escapeHtml(opt)}</option>`
    ).join('');
}

function projectHasAutoGeneratedSamples(project) {
    const p = project || currentProject;
    if (!p) return false;
    return ((p.airSamples || []).some(s => s.autoCreated)
        || (p.wipeSamples || []).some(s => s.autoCreated));
}

// Export for onclick handlers
window.updateSampleCalc = updateSampleCalc;

// ============================================
// MODAL FUNCTIONS
// ============================================

function openEditProjectModal() {
    closeAllModals();
    // Create a larger modal for all fields
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 650px; max-height: 90vh; overflow-y: auto;">
            <h3 class="text-lg font-semibold mb-2">Edit Project Details</h3>
            
            <div class="space-y-2">
                <!-- Project Info Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Project Information</h4>
                    <div>
                        <label class="block text-xs font-medium text-gray-700 mb-0.5">Project Number *</label>
                        <input type="text" id="edit-project-number" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.projectNumber || '')}">
                    </div>
                </div>
                
                <!-- Site Info Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Site Information</h4>
                    <div class="space-y-1.5">
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Site Name *</label>
                            <input type="text" id="edit-site-name" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.siteName || currentProject.name || '')}">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Site Address *</label>
                            <input type="text" id="edit-site-address" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.siteAddress || '')}">
                        </div>
                    </div>
                </div>
                
                <!-- Client Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Client</h4>
                    <div class="space-y-1.5">
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Client Name</label>
                            <input type="text" id="edit-client-name" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.clientName || '')}">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Client Phone</label>
                            <input type="tel" id="edit-client-phone" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.clientPhone || '')}">
                        </div>
                    </div>
                </div>
                
                <!-- Site Contact Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Site Contact</h4>
                    <div class="grid grid-cols-2 gap-2">
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Site Contact Name</label>
                            <input type="text" id="edit-contact-name" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.clientContactName || '')}">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Site Contact Phone Number</label>
                            <input type="tel" id="edit-contact-phone" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.clientContactPhone || '')}">
                        </div>
                    </div>
                </div>
                
                <!-- Contractor Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Abatement Contractor</h4>
                    <div class="space-y-1.5">
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Contractor Name</label>
                            <input type="text" id="edit-contractor" class="w-full py-2 px-3 text-sm border rounded-lg" placeholder="Contractor company name" value="${escapeHtml(currentProject.contractor || '')}">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700 mb-0.5">Contractor Phone Number</label>
                            <input type="tel" id="edit-contractor-phone" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.contractorPhone || '')}">
                        </div>
                        <div class="grid grid-cols-2 gap-2">
                            <div>
                                <label class="block text-xs font-medium text-gray-700 mb-0.5">Foreman Name</label>
                                <input type="text" id="edit-foreman-name" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.foremanName || '')}">
                            </div>
                            <div>
                                <label class="block text-xs font-medium text-gray-700 mb-0.5">Foreman Phone Number</label>
                                <input type="tel" id="edit-foreman-phone" class="w-full py-2 px-3 text-sm border rounded-lg" value="${escapeHtml(currentProject.foremanPhone || '')}">
                            </div>
                        </div>
                    </div>
                </div>
                
                <!-- Project Folder Section -->
                <div class="border-b pb-2">
                    <h4 class="font-medium text-gray-800 text-sm mb-1.5">Project Folder Location</h4>
                    <div class="flex gap-2">
                        <input type="text" id="edit-project-folder" class="flex-1 py-2 px-3 text-sm border rounded-lg" placeholder="e.g., C:\\Projects\\24-001" value="${escapeHtml(currentProject.projectFolderPath || '')}" ${typeof window !== 'undefined' && window.electronAPI ? 'readonly' : ''}>
                        ${typeof window !== 'undefined' && window.electronAPI ? `
                        <button type="button" id="edit-project-folder-browse" class="btn btn-secondary px-3 py-1.5 text-sm whitespace-nowrap">Browse</button>
                        ` : ''}
                    </div>
                    <p class="text-xs text-gray-500 mt-0.5">Optional. Click to open in file explorer after saving.</p>
                </div>
            </div>
            
            <div class="modal-footer flex justify-end gap-3 mt-4 pt-5 border-t">
                <button class="btn btn-secondary modal-cancel-btn py-2.5 px-5">Cancel</button>
                <button class="btn btn-primary modal-save-btn py-2.5 px-5">Save Changes</button>
            </div>
        </div>
    `;
    
    // Track mouse down position to prevent closing when dragging from inside modal
    let mouseDownOnBackdrop = false;
    
    modal.addEventListener('mousedown', (e) => {
        mouseDownOnBackdrop = (e.target === modal);
    });
    
    // Handle backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) {
            modal.remove();
        }
        mouseDownOnBackdrop = false;
    });
    
    // Handle Cancel
    modal.querySelector('.modal-cancel-btn').addEventListener('click', () => modal.remove());

    // Browse button for project folder (Electron only)
    modal.querySelector('#edit-project-folder-browse')?.addEventListener('click', async () => {
        if (window.electronAPI?.selectFolder) {
            const result = await window.electronAPI.selectFolder();
            if (result?.success && result.folderPath) {
                const input = modal.querySelector('#edit-project-folder');
                if (input) input.value = result.folderPath;
            }
        }
    });
    
    // Handle Save
    modal.querySelector('.modal-save-btn').addEventListener('click', () => {
        const projectNumber = document.getElementById('edit-project-number').value.trim();
        const siteName = document.getElementById('edit-site-name').value.trim();
        const siteAddress = document.getElementById('edit-site-address').value.trim();
        
        if (!projectNumber) {
            alert('Please enter a project number');
            return;
        }
        if (!siteName) {
            alert('Please enter a site name');
            return;
        }

        const previousProjectNumber = currentProject.projectNumber || '';

        // Update all fields
        currentProject.projectNumber = projectNumber;
        syncAirSampleIdsForProjectNumber(previousProjectNumber, projectNumber);
        syncWipeSampleIdsForProjectNumber(previousProjectNumber, projectNumber);
        currentProject.siteName = siteName;
        currentProject.name = siteName;
        currentProject.siteAddress = siteAddress;
        currentProject.clientName = document.getElementById('edit-client-name').value.trim();
        currentProject.contractor = document.getElementById('edit-contractor').value.trim();
        currentProject.foremanName = document.getElementById('edit-foreman-name').value.trim();
        currentProject.foremanPhone = document.getElementById('edit-foreman-phone').value.trim();
        currentProject.contractorPhone = document.getElementById('edit-contractor-phone').value.trim();
        currentProject.clientContactName = document.getElementById('edit-contact-name').value.trim();
        currentProject.clientContactPhone = document.getElementById('edit-contact-phone').value.trim();
        currentProject.clientPhone = document.getElementById('edit-client-phone').value.trim();
        currentProject.projectFolderPath = document.getElementById('edit-project-folder')?.value.trim() || undefined;
        
        modal.remove();
        saveCurrentProject();
        renderProject();
    });
    
    document.body.appendChild(modal);
    
    // Focus first input and apply phone formatting
    setTimeout(() => {
        document.getElementById('edit-project-number')?.focus();
        // Apply phone formatting to all phone inputs
        const phoneInputs = modal.querySelectorAll('input[type="tel"]');
        phoneInputs.forEach(input => applyPhoneFormatting(input));
    }, 50);
}

function openAddBuildingModal() {
    const modal = createModal('Add Building', `
        <div class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Building Name</label>
                <input type="text" id="new-building-name" class="w-full p-3 border rounded-lg" placeholder="e.g., Main Building, Building A">
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Comments (optional)</label>
                <textarea id="new-building-comments" class="w-full p-3 border rounded-lg" rows="2" placeholder="Additional notes"></textarea>
            </div>
        </div>
    `, () => {
        const name = document.getElementById('new-building-name').value.trim();
        if (!name) {
            alert('Please enter a building name');
            return false;
        }
        const comments = document.getElementById('new-building-comments').value.trim();
        
        if (!currentProject.buildings) currentProject.buildings = [];
        currentProject.buildings.push({
            id: generateId(),
            name,
            comments,
            spaces: []
        });
        saveCurrentProject();
        renderProject();
    });
}

function openEditBuildingModal(buildingId) {
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    if (!building) return;
    
    const modal = createModal('Edit Building', `
        <div class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Building Name</label>
                <input type="text" id="edit-building-name" class="w-full p-3 border rounded-lg" value="${escapeHtml(building.name)}">
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Comments (optional)</label>
                <textarea id="edit-building-comments" class="w-full p-3 border rounded-lg" rows="2">${escapeHtml(building.comments || '')}</textarea>
            </div>
        </div>
    `, () => {
        const name = document.getElementById('edit-building-name').value.trim();
        if (!name) {
            alert('Please enter a building name');
            return false;
        }
        building.name = name;
        building.comments = document.getElementById('edit-building-comments').value.trim();
        saveCurrentProject();
        renderProject();
    });
}

function deleteBuilding(buildingId) {
    if (!confirm('Delete this building and all its spaces? This cannot be undone.')) return;
    currentProject.buildings = currentProject.buildings.filter(b => b.id !== buildingId);
    saveCurrentProject();
    renderProject();
}

/** Add Space from Buildings & Spaces card header (next to + Add Building). */
function openAddSpaceFromHeader() {
    const buildings = currentProject.buildings || [];
    if (buildings.length === 0) {
        showNotification('Add a building before adding spaces.', true);
        return;
    }
    if (buildings.length === 1) {
        openAddSpaceModal(buildings[0].id);
        return;
    }
    const selectId = 'add-space-building-select-' + Date.now();
    const optionsHtml = buildings.map(b =>
        `<option value="${escapeHtml(String(b.id))}">${escapeHtml(b.name || 'Building')}</option>`
    ).join('');
    createModal(
        'Add space — choose building',
        `<div>
            <label for="${selectId}" class="block text-sm font-medium text-gray-700 mb-1">Building</label>
            <select id="${selectId}" class="w-full border border-gray-300 rounded-md px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500">${optionsHtml}</select>
        </div>`,
        () => {
            // Read what the user actually selected — pre-selecting the last
            // building happens at open, never here (it would override their pick).
            const sel = document.getElementById(selectId);
            const id = sel && sel.value;
            if (!id) return false;
            setLastBuildingId(currentProject.id, id);
            setTimeout(() => openAddSpaceModal(id), 0);
            return true;
        }
    );
    const buildingPickerSelect = document.getElementById(selectId);
    if (buildingPickerSelect) applyLastBuildingSelection(buildingPickerSelect);
}

function openAddSpaceModal(buildingId) {
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    if (!building) return;
    
    openSpaceMaterialModal(building, null);
}

// Combined modal for adding/editing space with material assignment
function openSpaceMaterialModal(building, existingSpace) {
    closeAllModals();
    const isEdit = !!existingSpace;
    const projectMaterials = currentProject.materials || [];
    
    // Build material rows HTML
    const buildMaterialRows = (spaceMaterials = []) => {
        if (projectMaterials.length === 0) {
            return '<p class="text-amber-600 text-sm">⚠ Add site materials first before creating spaces.</p>';
        }
        
        return projectMaterials.map(pm => {
            const assigned = spaceMaterials.find(sm => sm.materialId === pm.id || sm.name === pm.name);
            const qty = assigned ? assigned.quantity : '';
            const remaining = (pm.totalQuantity || 0) - getAssignedQuantity(pm.id) + (assigned ? parseFloat(assigned.quantity) || 0 : 0);
            
            return `
                <div class="modal-material-row">
                    <input type="checkbox" id="mat-check-${pm.id}" class="h-4 w-4 rounded border-gray-300 text-indigo-600"
                           ${assigned ? 'checked' : ''} onchange="toggleMaterialRow('${pm.id}')">
                    <label for="mat-check-${pm.id}" class="modal-check-label" style="flex:1;">
                        <span class="modal-check-title">${escapeHtml(pm.name)} ${hazardTypeBadgeHtml(pm)}</span>
                        <span class="modal-check-subtitle">(${remaining > 0 ? remaining : 0} ${displayUnit(pm.unit)} remaining)</span>
                    </label>
                    <div class="flex items-center gap-2" id="mat-qty-row-${pm.id}" style="${assigned ? '' : 'opacity: 0.4'}">
                        <input type="number" id="mat-qty-${pm.id}" class="p-2 border rounded text-sm"
                               style="width: 6.5rem;" maxlength="6" max="999999"
                               placeholder="Qty" value="${qty}" ${assigned ? '' : 'disabled'} min="0" step="any">
                        <span class="text-xs text-gray-500 w-8">${displayUnit(pm.unit)}</span>
                    </div>
                </div>
            `;
        }).join('');
    };
    
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 600px;">
            <h3>${isEdit ? 'Edit Space' : `Add Space to ${escapeHtml(building.name)}`}</h3>
            <div class="space-y-4">
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Space Name *</label>
                        <input type="text" id="space-name" class="w-full p-3 border rounded-lg" placeholder="e.g., Room 101" 
                               value="${isEdit ? escapeHtml(existingSpace.name) : ''}">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Description</label>
                        <input type="text" id="space-description" class="w-full p-3 border rounded-lg" placeholder="e.g., First Floor"
                               value="${isEdit ? escapeHtml(existingSpace.description || '') : ''}">
                    </div>
                </div>
                
                <div class="border-t pt-4">
                    <h4 class="font-medium text-gray-800 mb-2">Assign Materials to This Space</h4>
                    <p class="text-xs text-gray-500 mb-3">Check materials and enter quantities found in this space.</p>
                    <div id="space-materials-list" class="modal-selection-box max-h-64 overflow-y-auto">
                        ${buildMaterialRows(isEdit ? existingSpace.materials : [])}
                    </div>
                    <div id="space-new-materials" class="space-y-2 mt-2"></div>
                    <button type="button" id="add-inline-material-btn" class="modal-inline-add-btn">
                        <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M12 5v14M5 12h14"/></svg>
                        Add Material
                    </button>
                </div>
            </div>
            
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary modal-cancel-btn">Cancel</button>
                <button type="button" class="btn btn-primary modal-save-btn">Save Space</button>
            </div>
        </div>
    `;
    
    // Toggle material row
    window.toggleMaterialRow = (materialId) => {
        const checkbox = document.getElementById(`mat-check-${materialId}`);
        const qtyInput = document.getElementById(`mat-qty-${materialId}`);
        const qtyRow = document.getElementById(`mat-qty-row-${materialId}`);
        
        if (checkbox.checked) {
            qtyInput.disabled = false;
            qtyRow.style.opacity = '1';
            qtyInput.focus();
        } else {
            qtyInput.disabled = true;
            qtyRow.style.opacity = '0.4';
            qtyInput.value = '';
        }
    };
    
    // Track mouse down position to prevent closing when dragging from inside modal
    let mouseDownOnBackdrop = false;
    
    modal.addEventListener('mousedown', (e) => {
        mouseDownOnBackdrop = (e.target === modal);
    });
    
    // Handle backdrop click
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) {
            modal.remove();
        }
        mouseDownOnBackdrop = false;
    });
    
    // Handle Cancel
    modal.querySelector('.modal-cancel-btn').addEventListener('click', () => modal.remove());
    
    // Handle Save
    modal.querySelector('.modal-save-btn').addEventListener('click', () => {
        const name = document.getElementById('space-name').value.trim();
        if (!name) {
            alert('Please enter a space name');
            return;
        }
        
        const description = document.getElementById('space-description').value.trim();
        
        // Collect assigned materials
        const assignedMaterials = [];
        projectMaterials.forEach(pm => {
            const checkbox = document.getElementById(`mat-check-${pm.id}`);
            const qtyInput = document.getElementById(`mat-qty-${pm.id}`);
            if (checkbox?.checked) {
                const qty = parseFloat(qtyInput?.value) || 0;
                if (qty > 0) {
                    assignedMaterials.push({
                        id: generateId(),
                        materialId: pm.id,
                        name: pm.name,
                        quantity: qty,
                        unit: pm.unit || 'units'
                    });
                    
                    // Update total quantity if assigned exceeds total
                    const newAssigned = getAssignedQuantity(pm.id) - (isEdit ? 
                        ((existingSpace.materials || []).find(m => m.materialId === pm.id)?.quantity || 0) : 0) + qty;
                    if (newAssigned > (pm.totalQuantity || 0)) {
                        pm.totalQuantity = newAssigned;
                    }
                }
            }
        });

        // Collect inline new materials, persist them to site materials, and assign to this space
        modal.querySelectorAll('.new-mat-row').forEach(row => {
            const newName = row.querySelector('.new-mat-name')?.value.trim();
            if (!newName) return;
            const newQty = parseFloat(row.querySelector('.new-mat-qty')?.value) || 0;
            const newUnit = row.querySelector('.new-mat-unit')?.value || 'SF';
            const rowHazards = [];
            if (row.querySelector(`#${rowId}-hazard-asb`)?.checked) rowHazards.push('asbestos');
            if (row.querySelector(`#${rowId}-hazard-pb`)?.checked) rowHazards.push('lead');
            const siteMat = findOrCreateSiteMaterial(newName, newUnit, newQty, rowHazards.length ? rowHazards : ['asbestos']);
            if (!siteMat) return;

            if (newQty > 0) {
                assignedMaterials.push({
                    id: generateId(),
                    materialId: siteMat.id,
                    name: siteMat.name,
                    quantity: newQty,
                    unit: siteMat.unit || newUnit
                });
            }
        });
        
        if (isEdit) {
            existingSpace.name = name;
            existingSpace.description = description;
            existingSpace.materials = assignedMaterials;
        } else {
            if (!building.spaces) building.spaces = [];
            building.spaces.push({
                id: generateId(),
                name,
                description,
                materials: assignedMaterials
            });
        }
        
        modal.remove();
        saveCurrentProject();
        renderProject();
    });
    
    document.body.appendChild(modal);

    const newMatContainer = modal.querySelector('#space-new-materials');
    const addInlineMatBtn = modal.querySelector('#add-inline-material-btn');
    let inlineMatRowCounter = 0;
    const buildNewMatRow = () => {
        const rowId = `inline-mat-${++inlineMatRowCounter}`;
        return `<div class="new-mat-row modal-material-row" style="flex-wrap:wrap;">
            <button type="button" class="new-mat-remove" style="background:transparent;border:none;cursor:pointer;color:var(--text-muted);font-size:18px;line-height:1;padding:0;width:1.25rem;" title="Remove">&times;</button>
            <input type="text" class="new-mat-name" style="flex:1;min-width:120px;width:auto !important;" placeholder="Material Name">
            <div style="display:flex;gap:10px;align-items:center;">
                ${buildModalCheckboxRow(`${rowId}-hazard-asb`, `${rowId}-hazard-checkbox`, 'data-hazard="asbestos" checked', 'Asb', 'style="padding:0;margin:0;"')}
                ${buildModalCheckboxRow(`${rowId}-hazard-pb`, `${rowId}-hazard-checkbox`, 'data-hazard="lead"', 'Pb', 'style="padding:0;margin:0;"')}
            </div>
            <input type="number" class="new-mat-qty" style="width:5.5rem !important;flex-shrink:0;" min="0" step="any" placeholder="Qty">
            <select class="new-mat-unit" style="width:auto !important;flex-shrink:0;padding:7px 8px;">
                <option value="SF">ft\u00b2</option>
                <option value="LF">LF</option>
                <option value="EA">EA</option>
                <option value="CF">ft\u00b3</option>
            </select>
        </div>`;
    };
    if (addInlineMatBtn && newMatContainer) {
        addInlineMatBtn.addEventListener('click', () => {
            newMatContainer.insertAdjacentHTML('beforeend', buildNewMatRow());
            const rows = newMatContainer.querySelectorAll('.new-mat-row .new-mat-name');
            rows[rows.length - 1]?.focus();
        });
        newMatContainer.addEventListener('click', (e) => {
            const btn = e.target.closest('.new-mat-remove');
            if (!btn) return;
            btn.closest('.new-mat-row')?.remove();
        });
    }
    
    setTimeout(() => document.getElementById('space-name')?.focus(), 50);
}

function openEditSpaceModal(buildingId, spaceId) {
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    const space = building?.spaces?.find(s => s.id === spaceId);
    if (!space) return;
    
    openSpaceMaterialModal(building, space);
}

function deleteSpace(buildingId, spaceId) {
    if (!confirm('Delete this space and all its materials? This cannot be undone.')) return;
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    if (building) {
        building.spaces = building.spaces.filter(s => s.id !== spaceId);
        saveCurrentProject();
        renderProject();
    }
}

function openAddMaterialModal() {
    const materials = currentProject.materials || [];
    const hasMaterials = materials.length > 0;
    const defaultSelectedId = hasMaterials ? materials[0].id : NEW_MATERIAL_SELECT_VALUE;
    const defaultMaterial = hasMaterials ? materials[0] : null;

    const modal = createModal('Add Site Material', `
        <div class="space-y-4 material-form">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="site-material-select">Site Material</label>
                <select id="site-material-select" class="w-full p-3 border rounded-lg bg-white">
                    ${buildSiteMaterialSelectOptionsHtml(materials, {
                        newLabel: 'New Site Material',
                        selectedId: defaultSelectedId
                    })}
                </select>
            </div>
            <div id="site-material-name-wrap"${hasMaterials ? ' style="display:none"' : ''}>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="new-material-name">Material Name</label>
                <input type="text" id="new-material-name" class="w-full p-3 border rounded-lg" placeholder="e.g., 9x9 VAT, Pipe Insulation">
            </div>
            ${buildMaterialQtyUnitRowHtml({
                qtyId: 'new-material-quantity',
                unitId: 'new-material-unit',
                qtyLabel: 'Total Quantity',
                qtyValue: defaultMaterial ? (defaultMaterial.totalQuantity || 0) : '',
                selectedUnit: defaultMaterial?.unit || 'SF'
            })}
            <div id="site-material-hazard-wrap">
                ${buildMaterialHazardSelectorHtml('new-material', getMaterialHazardTypes(defaultMaterial))}
            </div>
        </div>
    `, () => {
        const selectedId = document.getElementById('site-material-select')?.value;
        const isNew = selectedId === NEW_MATERIAL_SELECT_VALUE;
        const hazardTypes = readMaterialHazardsFromForm('new-material');
        if (!hazardTypes.length) {
            alert('Select at least one hazard (Asbestos and/or Lead).');
            return false;
        }
        const totalQuantity = parseFloat(document.getElementById('new-material-quantity').value) || 0;
        const unit = document.getElementById('new-material-unit').value || 'SF';

        if (!isNew) {
            const material = (currentProject.materials || []).find(m => m.id === selectedId);
            if (!material) {
                alert('Please select a site material');
                return false;
            }
            material.totalQuantity = totalQuantity;
            material.unit = unit;
            applyMaterialHazards(material, hazardTypes);
            saveCurrentProject();
            renderProject();
            return;
        }

        const name = document.getElementById('new-material-name').value.trim();
        if (!name) {
            alert('Please enter a material name');
            return false;
        }

        if (!currentProject.materials) currentProject.materials = [];
        currentProject.materials.push({
            id: generateId(),
            name,
            totalQuantity,
            unit,
            hazardTypes,
            hazardType: hazardTypes.length > 1 ? 'both' : hazardTypes[0]
        });
        saveCurrentProject();
        renderProject();
    });

    wireMaterialSelectToggle(modal, {
        selectId: 'site-material-select',
        nameWrapId: 'site-material-name-wrap',
        nameInputId: 'new-material-name',
        hazardPrefix: 'new-material',
        quantityId: 'new-material-quantity',
        unitId: 'new-material-unit',
        syncExistingFields: true
    });
}

function openEditMaterialModal(materialId) {
    const material = currentProject.materials?.find(m => m.id === materialId);
    if (!material) return;
    
    const oldName = material.name;
    
    const modal = createModal('Edit Material', `
        <div class="space-y-4 material-form">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="edit-material-name">Material Name</label>
                <input type="text" id="edit-material-name" class="w-full p-3 border rounded-lg" value="${escapeHtml(material.name)}">
            </div>
            ${buildMaterialQtyUnitRowHtml({
                qtyId: 'edit-material-quantity',
                unitId: 'edit-material-unit',
                qtyLabel: 'Total Quantity',
                qtyValue: material.totalQuantity || 0,
                selectedUnit: material.unit || 'SF'
            })}
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="edit-material-hmr">HMR# (optional)</label>
                <input type="text" id="edit-material-hmr" class="w-full p-3 border rounded-lg" placeholder="e.g., 01" value="${escapeHtml(material.hmrNumber || '')}">
            </div>
            ${buildMaterialHazardSelectorHtml('edit-material', getMaterialHazardTypes(material))}
        </div>
    `, () => {
        const name = document.getElementById('edit-material-name').value.trim();
        if (!name) {
            alert('Please enter a material name');
            return false;
        }
        
        const newName = name;
        const newUnit = document.getElementById('edit-material-unit').value;
        
        // If the name changed, propagate to all spaces and containments
        if (oldName !== newName) {
            propagateMaterialNameChange(materialId, oldName, newName);
        }
        
        material.name = newName;
        material.totalQuantity = parseFloat(document.getElementById('edit-material-quantity').value) || 0;
        material.unit = newUnit;
        material.hmrNumber = (document.getElementById('edit-material-hmr').value || '').trim() || undefined;
        const hazardTypes = readMaterialHazardsFromForm('edit-material');
        if (!hazardTypes.length) {
            alert('Select at least one hazard (Asbestos and/or Lead).');
            return false;
        }
        applyMaterialHazards(material, hazardTypes);
        saveCurrentProject();
        renderProject();
    });
}

/**
 * Propagate a material name change across all spaces (in buildings) and containments.
 * Matches by materialId first, then falls back to old name matching.
 */
function propagateMaterialNameChange(materialId, oldName, newName) {
    // Update in building spaces
    (currentProject.buildings || []).forEach(building => {
        (building.spaces || []).forEach(space => {
            (space.materials || []).forEach(sm => {
                if (sm.materialId === materialId || sm.name === oldName) {
                    sm.name = newName;
                }
            });
        });
    });
    
    // Update in containment materials and containment spaces
    (currentProject.containments || []).forEach(containment => {
        // Update aggregated containment materials
        (containment.materials || []).forEach(cm => {
            if (cm.materialId === materialId || cm.name === oldName || cm.materialName === oldName) {
                cm.name = newName;
                cm.materialName = newName;
            }
        });
        
        // Update containment space materials
        (containment.spaces || []).forEach(space => {
            (space.materials || []).forEach(sm => {
                if (sm.materialId === materialId || sm.name === oldName) {
                    sm.name = newName;
                }
            });
        });
    });
}

function deleteMaterial(materialId) {
    if (!confirm('Delete this material? This cannot be undone.')) return;
    currentProject.materials = currentProject.materials.filter(m => m.id !== materialId);
    saveCurrentProject();
    renderProject();
}

// ============================================
// BULK SAMPLING
// ============================================

function getNextBulkSampleLetter(materialId, hmrNumber) {
    const existing = (currentProject.bulkSamples || []).filter(
        s => s.materialId === materialId && (s.hmrNumber || '').trim() === (hmrNumber || '').trim()
    );
    const count = existing.length;
    if (count >= 26) return String.fromCharCode(65 + 25); // Z
    return String.fromCharCode(65 + count);
}

function openBulkSampleModal(materialId) {
    const material = currentProject.materials?.find(m => m.id === materialId);
    if (!material) return;

    const existingHmr = material.hmrNumber || (() => {
        const existing = (currentProject.bulkSamples || []).find(s => s.materialId === materialId);
        return existing?.hmrNumber || (existing?.sampleId ? String(existing.sampleId).replace(/[A-Z]$/i, '') : '') || '';
    })();
    const hmrValue = escapeHtml(existingHmr);
    const materialHazards = getMaterialHazardTypes(material);

    const modal = createModal('Add Bulk Sample', `
        <p class="text-sm text-gray-600 mb-4">Material: <strong>${escapeHtml(material.name)}</strong> ${hazardTypeBadgeHtml(material)}</p>
        <div class="space-y-4">
            ${buildSampleHazardSelectorHtml('bulk-sample', materialHazards)}
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Date Sampled</label>
                <input type="date" id="bulk-sample-date" class="w-full p-3 border rounded-lg" value="${getTodayLocal()}">
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">HMR#</label>
                <input type="text" id="bulk-sample-hmr" class="w-full p-3 border rounded-lg" placeholder="e.g., 01" value="${hmrValue}">
            </div>
            <div id="bulk-sample-id-preview" class="rounded-lg bg-indigo-50 border border-indigo-200 px-3 py-2 text-sm">
                <span class="font-medium text-indigo-800">Sample ID:</span> <span id="bulk-sample-id-value" class="font-mono font-semibold text-indigo-900">—</span>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Description / Location</label>
                <textarea id="bulk-sample-location" class="w-full p-3 border rounded-lg" rows="2" placeholder="Where the material was sampled"></textarea>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Comments (optional)</label>
                <input type="text" id="bulk-sample-comments" class="w-full p-3 border rounded-lg" placeholder="Optional">
            </div>
        </div>
    `, () => {
        const hmrNumber = (document.getElementById('bulk-sample-hmr').value || '').trim();
        const location = (document.getElementById('bulk-sample-location').value || '').trim();
        const comments = (document.getElementById('bulk-sample-comments').value || '').trim();

        if (!hmrNumber) {
            alert('Please enter an HMR#');
            return false;
        }
        if (!location) {
            alert('Please enter a description/location');
            return false;
        }

        const hazardType = readSampleHazardFromForm('bulk-sample', materialHazards);
        if (!hazardType) {
            alert('Please select whether this sample is for Asbestos or Lead.');
            return false;
        }

        const letter = getNextBulkSampleLetter(materialId, hmrNumber);
        const sampleId = hmrNumber + letter;

        if (!currentProject.bulkSamples) currentProject.bulkSamples = [];
        currentProject.bulkSamples.push({
            id: generateId(),
            materialId,
            materialName: material.name,
            hmrNumber,
            location,
            sampleId,
            hazardType,
            analysisType: defaultBulkAnalysisType(hazardType),
            date: document.getElementById('bulk-sample-date').value || getTodayLocal(),
            inspectorName: typeof getInspectorProfile === 'function' ? (getInspectorProfile().name || '') : '',
            comments
        });
        if (!material.hmrNumber) material.hmrNumber = hmrNumber;
        saveCurrentProject();
        renderProject();
    });
    setTimeout(() => {
        const hmrInput = document.getElementById('bulk-sample-hmr');
        const previewEl = document.getElementById('bulk-sample-id-value');
        const updatePreview = () => {
            const hmr = (hmrInput?.value || '').trim();
            if (!hmr) {
                if (previewEl) previewEl.textContent = '—';
                return;
            }
            const letter = getNextBulkSampleLetter(materialId, hmr);
            if (previewEl) previewEl.textContent = hmr + letter;
        };
        updatePreview();
        hmrInput?.addEventListener('input', updatePreview);
        hmrInput?.focus();
    }, 50);
}

function openPrintBulkSamplesModal(materialId) {
    // When called from header button (no materialId), show material selector if multiple materials have bulk samples
    if (!materialId) {
        const materialsWithBulk = (currentProject.materials || []).filter(m =>
            (currentProject.bulkSamples || []).some(s => s.materialId === m.id)
        );
        if (materialsWithBulk.length === 0) {
            showNotification('No bulk samples to print.', true);
            return;
        }
        if (materialsWithBulk.length === 1) {
            openPrintBulkSamplesModal(materialsWithBulk[0].id);
            return;
        }
        const optionsHtml = materialsWithBulk.map(m =>
            `<option value="${m.id}">${escapeHtml(m.name)}</option>`
        ).join('');
        createModal('Select Material', `
            <p class="text-sm text-gray-600 mb-4">Select the material whose bulk samples you want to print.</p>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Material</label>
                <select id="print-bulk-material-select" class="w-full p-3 border rounded-lg bg-white">
                    ${optionsHtml}
                </select>
            </div>
        `, () => {
            const selectedId = document.getElementById('print-bulk-material-select').value;
            if (selectedId) openPrintBulkSamplesModal(selectedId);
            return true;
        });
        return;
    }

    const material = currentProject.materials?.find(m => m.id === materialId);
    const bulkSamples = (currentProject.bulkSamples || []).filter(s => s.materialId === materialId);
    if (!material || bulkSamples.length === 0) {
        showNotification('No bulk samples for this material.', true);
        return;
    }

    const primarySample = bulkSamples[0] || {};
    const inspectorName = primarySample.inspectorName || (typeof getInspectorProfile === 'function' ? getInspectorProfile().name : '') || '';
    const inspectorEmail = (typeof getInspectorProfile === 'function' ? getInspectorProfile().email : '') || '';

    const sampleCheckboxesHtml = bulkSamples.map(sample => {
        const hz = getBulkSampleHazardType(sample, material);
        return buildModalSelectionOption(
        `print-bulk-sample-${sample.id}`,
        'print-bulk-sample-checkbox',
        sample.id,
        true,
        escapeHtml(sample.sampleId || sample.id || 'No ID'),
        `Bulk ${hazardTypeLabel(hz)} · ${escapeHtml(sample.location || '')}`
    );
    }).join('');

    const modal = createModal('Print Bulk Sample Chain of Custody', `
        <p class="text-sm text-gray-600 mb-4">Material: <strong>${escapeHtml(material.name)}</strong>. Select samples and complete the form to generate the lab submission.</p>
        <div class="space-y-4">
            <div>
                <div class="flex items-center justify-between mb-2">
                    <label class="block text-sm font-medium text-gray-700">Select Samples to Print</label>
                    <div class="flex gap-2">
                        <button type="button" id="print-bulk-select-all" class="text-xs font-medium" style="color:#4f46e5;">Select All</button>
                        <span class="text-gray-300">|</span>
                        <button type="button" id="print-bulk-select-none" class="text-xs font-medium" style="color:#4f46e5;">Select None</button>
                    </div>
                </div>
                <div id="print-bulk-samples-list" class="modal-selection-box max-h-48 overflow-y-auto">
                    ${sampleCheckboxesHtml}
                </div>
                <p id="print-bulk-sample-count" class="text-xs text-gray-500 mt-2"><strong>${bulkSamples.length}</strong> sample${bulkSamples.length > 1 ? 's' : ''} selected</p>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Collected By</label>
                    <input type="text" id="print-bulk-inspector" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorName)}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Bill 2 / Lab Account Number</label>
                    <input type="text" id="print-bulk-lab-number" class="w-full p-2.5 border rounded-lg" placeholder="e.g., LAB-001">
                </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Send Results To (Email)</label>
                    <input type="email" id="print-bulk-email" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorEmail)}" placeholder="email@example.com">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Laboratory</label>
                    <input type="text" id="print-bulk-lab" class="w-full p-2.5 border rounded-lg" placeholder="e.g., FACS, EMSL">
                </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Type of Analysis</label>
                    <select id="print-bulk-analysis" class="w-full p-2.5 border rounded-lg bg-white">
                        ${buildBulkAnalysisSelectHtml(bulkSamples, material)}
                    </select>
                    <p id="print-bulk-analysis-note" class="text-xs text-gray-500 mt-1"></p>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Turn Around Time</label>
                    <input type="text" id="print-bulk-turnaround" class="w-full p-2.5 border rounded-lg" placeholder="e.g., 24-Hour, 5-Day">
                </div>
            </div>

            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Special Instructions</label>
                <textarea id="print-bulk-instructions" rows="2" class="w-full p-2.5 border rounded-lg" placeholder="Optional special instructions for the lab..."></textarea>
            </div>
        </div>
    `, async () => {
        const selectedSampleIds = Array.from(document.querySelectorAll('.print-bulk-sample-checkbox:checked')).map(cb => cb.value);
        if (selectedSampleIds.length === 0) {
            showNotification('Please select at least one sample to print.', true);
            return false;
        }
        const selectedSamples = bulkSamples.filter(s => selectedSampleIds.includes(s.id));
        const analysisType = document.getElementById('print-bulk-analysis').value;
        if (!analysisType) {
            showNotification('Select samples with the same hazard (asbestos or lead) before printing.', true);
            return false;
        }
        const formData = {
            inspectorName: document.getElementById('print-bulk-inspector').value.trim(),
            inspectorEmail: document.getElementById('print-bulk-email').value.trim(),
            labNumber: document.getElementById('print-bulk-lab-number').value.trim(),
            lab: document.getElementById('print-bulk-lab').value.trim(),
            analysisType,
            turnAroundTime: document.getElementById('print-bulk-turnaround').value.trim(),
            specialInstructions: document.getElementById('print-bulk-instructions').value.trim()
        };
        await printBulkSampleForm(currentProject, material, selectedSamples, formData);
    });

    setTimeout(() => {
        const sampleCheckboxes = document.querySelectorAll('.print-bulk-sample-checkbox');
        const sampleCountEl = document.getElementById('print-bulk-sample-count');
        const selectAllBtn = document.getElementById('print-bulk-select-all');
        const selectNoneBtn = document.getElementById('print-bulk-select-none');
        const updateSampleCount = () => {
            const checkedCount = document.querySelectorAll('.print-bulk-sample-checkbox:checked').length;
            if (sampleCountEl) sampleCountEl.innerHTML = `<strong>${checkedCount}</strong> sample${checkedCount !== 1 ? 's' : ''} selected`;
            const selectedIds = Array.from(document.querySelectorAll('.print-bulk-sample-checkbox:checked')).map(cb => cb.value);
            const selected = bulkSamples.filter(s => selectedIds.includes(s.id));
            updateBulkPrintAnalysisOptions(selected, material);
        };
        sampleCheckboxes.forEach(cb => cb.addEventListener('change', updateSampleCount));
        selectAllBtn?.addEventListener('click', () => { sampleCheckboxes.forEach(cb => cb.checked = true); updateSampleCount(); });
        selectNoneBtn?.addEventListener('click', () => { sampleCheckboxes.forEach(cb => cb.checked = false); updateSampleCount(); });
        updateBulkPrintAnalysisOptions(bulkSamples, material);
    }, 50);
}

async function printBulkSampleForm(project, material, bulkSamples, formData = {}) {
    try {
        const DocxtemplaterClass = window.Docxtemplater || (typeof Docxtemplater !== 'undefined' ? Docxtemplater : null);
        const PizZipClass = window.PizZip || (typeof PizZip !== 'undefined' ? PizZip : null);
        if (!DocxtemplaterClass || !PizZipClass) {
            showNotification('Document generation library is not loaded. Please refresh the page.', true);
            return;
        }

        const formatDate = (dateString) => {
            if (!dateString) return '';
            const date = new Date(dateString + (dateString.includes('T') ? '' : 'T00:00:00'));
            if (isNaN(date.getTime())) return '';
            return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
        };

        const formInspectorName = formData.inspectorName || '';
        const signatureBase64 = getInspectorSignatureBase64(formInspectorName);

        const sampleDates = bulkSamples.map(s => s.date).filter(Boolean);
        const uniqueDates = [...new Set(sampleDates)].sort();
        const datesCollected = uniqueDates.length > 1
            ? `${formatDate(uniqueDates[0])} - ${formatDate(uniqueDates[uniqueDates.length - 1])}`
            : (uniqueDates.length === 1 ? formatDate(uniqueDates[0]) : '');

        const samplesData = bulkSamples.map((sample, idx) => {
            const loc = sample.location || '';
            const cmt = sample.comments || '';
            const descParts = [loc, cmt].filter(Boolean);
            const sampleDescription = descParts.join(' — ') || '';
            return {
            sampleNumber: idx + 1,
            sampleID: sample.sampleId || sample.id || '',
            sampleDescription,
            sampleLocation: loc,
            sampleComments: cmt,
            sampleDate: formatDate(sample.date || getTodayLocal()),
            startTime: '',
            stopTime: '',
            timeElapsed: '',
            startFlow: '',
            stopFlow: '',
            averageFlow: '',
            sampleVolume: ''
        };
        });

        const templateData = {
            date: formatDate(getTodayLocal()),
            projectNumber: project.projectNumber || '',
            inspectorName: formInspectorName,
            datesCollected: datesCollected,
            analysisType: formData.analysisType || 'PLM - Standard',
            turnAroundTime: formData.turnAroundTime || '',
            siteName: project.siteName || '',
            spectialInstructions: formData.specialInstructions || '',
            inspectorEmail: formData.inspectorEmail || '',
            materialName: material.name,
            materialUnit: displayUnit(material.unit, 'units'),
            samplesBulk: samplesData,
            samples: samplesData,
            image: signatureBase64 || '',
            signature: signatureBase64 || '',
            ...buildChainOfCustodyTemplateData(formData)
        };

        showNotification('Loading Bulk Sample template...');
        const TEMPLATE_VERSION = '1.0';
        const templatePath = './templates/Bulk Sample Template.docx';
        const cacheBuster = `?v=${TEMPLATE_VERSION}&t=${Date.now()}`;
        const templateUrl = templatePath + cacheBuster;

        let arrayBuffer;
        if (window.electronAPI) {
            const result = await window.electronAPI.readTemplate('Bulk Sample Template.docx');
            if (!result.success) throw new Error(result.error || 'Failed to read template');
            const buf = result.data;
            arrayBuffer = buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        } else {
            const response = await fetch(templateUrl, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
            if (!response.ok) throw new Error(`Failed to load template: ${response.statusText}`);
            arrayBuffer = await response.arrayBuffer();
        }

        const zip = new PizZipClass(arrayBuffer);
        repairDocxPlaceholderTags(zip);
        const docOptions = {
            paragraphLoop: true,
            linebreaks: true,
            delimiters: { start: '{', end: '}' },
            nullGetter: () => ''
        };
        let doc;
        try {
            doc = new DocxtemplaterClass(zip, docOptions);
            doc.render({ ...templateData, image: '', signature: '' });
        } catch (renderErr) {
            throw renderErr;
        }

        const blob = doc.getZip().generate({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        });

        const fileName = `Bulk_Sample_COC_${project.projectNumber || 'Project'}_${(material.name || '').replace(/[^a-zA-Z0-9]/g, '_')}_${formatDate(getTodayLocal()).replace(/\//g, '_')}.docx`;
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        showNotification('Bulk sample COC document generated successfully.');
    } catch (error) {
        console.error('Error generating bulk sample document:', error);
        showNotification('Failed to generate document. Check the console for details.', true);
    }
}

// ============================================
// WIPE SAMPLES (LEAD)
// ============================================

function openAddWipeSampleModal() {
    if (!getProjectHazardSummary(currentProject).hasLead) {
        showNotification('Wipe samples require at least one Pb site material.', true);
        return;
    }
    const containmentOptions = (currentProject.containments || []).map(c =>
        `<option value="${c.id}">${escapeHtml(getContainmentDisplayName(c.name))}</option>`
    ).join('');

    const modal = createModal('Add Wipe Sample', `
        <div class="space-y-4">
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample ID</label>
                    <input type="text" id="wipe-sample-id" class="w-full p-3 border rounded-lg font-mono bg-gray-50" value="${escapeHtml(getNextWipeSampleId())}" readonly>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Date Sampled</label>
                    <input type="date" id="wipe-sample-date" class="w-full p-3 border rounded-lg" value="${getTodayLocal()}">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample Type</label>
                    <select id="wipe-sample-type" class="w-full p-3 border rounded-lg bg-white">
                        <option value="Clearance">Clearance</option>
                        <option value="Pre-Start Wipe Sample">Pre-Start Wipe Sample</option>
                    </select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Containment</label>
                    <select id="wipe-sample-containment" class="w-full p-3 border rounded-lg bg-white" required>
                        <option value="">-- Select --</option>
                        ${containmentOptions}
                    </select>
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Substrate</label>
                    <input type="text" id="wipe-sample-substrate" class="w-full p-3 border rounded-lg" placeholder="e.g., Concrete, Drywall">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Component</label>
                    <input type="text" id="wipe-sample-component" class="w-full p-3 border rounded-lg" placeholder="e.g., Floor, Window sill">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">ft²</label>
                    <input type="text" id="wipe-sample-sqft" class="w-full p-3 border rounded-lg" placeholder="Square footage sampled">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Location / Comments</label>
                    <input type="text" id="wipe-sample-location" class="w-full p-3 border rounded-lg" placeholder="Optional">
                </div>
            </div>
        </div>
    `, () => {
        const containmentId = document.getElementById('wipe-sample-containment').value;
        if (!containmentId) { showNotification('Select a containment.', true); return false; }
        const containment = currentProject.containments?.find(c => c.id === containmentId);
        const ctx = getWipeContextFromContainment(containment || {});
        if (!currentProject.wipeSamples) currentProject.wipeSamples = [];
        currentProject.wipeSamples.push({
            id: generateId(),
            sampleId: document.getElementById('wipe-sample-id').value.trim() || getNextWipeSampleId(),
            type: document.getElementById('wipe-sample-type').value,
            containmentId,
            containmentName: containment?.name || '',
            buildingName: ctx.buildingName,
            spaceName: ctx.spaceName,
            substrate: document.getElementById('wipe-sample-substrate').value.trim(),
            component: document.getElementById('wipe-sample-component').value.trim(),
            squareFeet: document.getElementById('wipe-sample-sqft').value.trim(),
            locationComment: document.getElementById('wipe-sample-location').value.trim(),
            date: document.getElementById('wipe-sample-date').value || getTodayLocal(),
            inspectorName: typeof getInspectorProfile === 'function' ? (getInspectorProfile().name || '') : '',
            autoCreated: false,
            createdAt: Date.now()
        });
        saveCurrentProject();
        renderProject();
        _shellRefresh();
    });
}

function openEditWipeSampleModal(sampleId) {
    const sample = (currentProject.wipeSamples || []).find(s => s.id === sampleId);
    if (!sample) return;
    const containmentOptions = (currentProject.containments || []).map(c =>
        `<option value="${c.id}" ${c.id === sample.containmentId ? 'selected' : ''}>${escapeHtml(getContainmentDisplayName(c.name))}</option>`
    ).join('');

    const modal = createModal('Edit Wipe Sample', `
        <div class="space-y-4">
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample ID</label>
                    <input type="text" id="wipe-edit-sample-id" class="w-full p-3 border rounded-lg font-mono" value="${escapeHtml(sample.sampleId || '')}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Date Sampled</label>
                    <input type="date" id="wipe-edit-date" class="w-full p-3 border rounded-lg" value="${sample.date || getTodayLocal()}">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample Type</label>
                    <select id="wipe-edit-type" class="w-full p-3 border rounded-lg bg-white">
                        <option value="Clearance" ${sample.type === 'Clearance' ? 'selected' : ''}>Clearance</option>
                        <option value="Pre-Start Wipe Sample" ${sample.type === 'Pre-Start Wipe Sample' || sample.type === 'Pre-Abatement' ? 'selected' : ''}>Pre-Start Wipe Sample</option>
                    </select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Containment</label>
                    <select id="wipe-edit-containment" class="w-full p-3 border rounded-lg bg-white">
                        ${containmentOptions}
                    </select>
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Substrate</label>
                    <input type="text" id="wipe-edit-substrate" class="w-full p-3 border rounded-lg" value="${escapeHtml(sample.substrate || '')}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Component</label>
                    <input type="text" id="wipe-edit-component" class="w-full p-3 border rounded-lg" value="${escapeHtml(sample.component || '')}">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">ft²</label>
                    <input type="text" id="wipe-edit-sqft" class="w-full p-3 border rounded-lg" value="${escapeHtml(sample.squareFeet || '')}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Location / Comments</label>
                    <input type="text" id="wipe-edit-location" class="w-full p-3 border rounded-lg" value="${escapeHtml(sample.locationComment || '')}">
                </div>
            </div>
        </div>
    `, () => {
        const containmentId = document.getElementById('wipe-edit-containment').value;
        const containment = currentProject.containments?.find(c => c.id === containmentId);
        const ctx = getWipeContextFromContainment(containment || sample);
        Object.assign(sample, {
            sampleId: document.getElementById('wipe-edit-sample-id').value.trim() || sample.sampleId,
            type: document.getElementById('wipe-edit-type').value,
            containmentId,
            containmentName: containment?.name || sample.containmentName || '',
            buildingName: ctx.buildingName || sample.buildingName || '',
            spaceName: ctx.spaceName || sample.spaceName || '',
            substrate: document.getElementById('wipe-edit-substrate').value.trim(),
            component: document.getElementById('wipe-edit-component').value.trim(),
            squareFeet: document.getElementById('wipe-edit-sqft').value.trim(),
            locationComment: document.getElementById('wipe-edit-location').value.trim(),
            date: document.getElementById('wipe-edit-date').value || sample.date
        });
        saveCurrentProject();
        renderProject();
        _shellRefresh();
    });

    const editFooter = modal.querySelector('.modal-footer');
    if (editFooter) {
        editFooter.classList.remove('justify-end');
        editFooter.classList.add('justify-between');
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-danger';
        deleteBtn.textContent = 'Delete Sample';
        deleteBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!confirm('Delete this wipe sample? This cannot be undone.')) return;
            dismissModal(modal);
            deleteWipeSample(sampleId);
        });
        editFooter.insertBefore(deleteBtn, editFooter.firstChild);
    }
}

function deleteWipeSample(sampleId) {
    currentProject.wipeSamples = (currentProject.wipeSamples || []).filter(s => s.id !== sampleId);
    saveCurrentProject();
    renderProject();
    _shellRefresh();
}

function openPrintWipeSamplesModal() {
    const wipeSamples = currentProject.wipeSamples || [];
    if (wipeSamples.length === 0) {
        showNotification('No wipe samples to print.', true);
        return;
    }

    const primarySample = wipeSamples[0] || {};
    const inspectorName = primarySample.inspectorName || (typeof getInspectorProfile === 'function' ? getInspectorProfile().name : '') || '';
    const inspectorEmail = (typeof getInspectorProfile === 'function' ? getInspectorProfile().email : '') || '';

    const sampleCheckboxesHtml = wipeSamples.map(sample => buildModalSelectionOption(
        `print-wipe-sample-${sample.id}`,
        'print-wipe-sample-checkbox',
        sample.id,
        true,
        escapeHtml(sample.sampleId || sample.id || 'No ID'),
        `${escapeHtml(sample.type || 'Wipe')} · ${escapeHtml(sample.containmentName || '')}`
    )).join('');

    const modal = createModal('Print Lead Wipe Chain of Custody', `
        <p class="text-sm text-gray-600 mb-4">Select wipe samples and complete the form to generate the lab submission.</p>
        <div class="space-y-4">
            <div>
                <div class="flex items-center justify-between mb-2">
                    <label class="block text-sm font-medium text-gray-700">Select Samples to Print</label>
                    <div class="flex gap-2">
                        <button type="button" id="print-wipe-select-all" class="text-xs font-medium" style="color:#4f46e5;">Select All</button>
                        <span class="text-gray-300">|</span>
                        <button type="button" id="print-wipe-select-none" class="text-xs font-medium" style="color:#4f46e5;">Select None</button>
                    </div>
                </div>
                <div id="print-wipe-samples-list" class="modal-selection-box max-h-48 overflow-y-auto">
                    ${sampleCheckboxesHtml}
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Collected By</label>
                    <input type="text" id="print-wipe-inspector" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorName)}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Bill 2 / Lab Account Number</label>
                    <input type="text" id="print-wipe-lab-number" class="w-full p-2.5 border rounded-lg" placeholder="e.g., LAB-001">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Send Results To (Email)</label>
                    <input type="email" id="print-wipe-email" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorEmail)}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Laboratory</label>
                    <input type="text" id="print-wipe-lab" class="w-full p-2.5 border rounded-lg" placeholder="e.g., FACS, EMSL">
                </div>
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Type of Analysis</label>
                    <select id="print-wipe-analysis" class="w-full p-2.5 border rounded-lg bg-white">
                        ${buildLeadAnalysisOptionsHtml(LEAD_ANALYSIS_OPTIONS[0])}
                    </select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Turn Around Time</label>
                    <input type="text" id="print-wipe-turnaround" class="w-full p-2.5 border rounded-lg" placeholder="e.g., 24-Hour, 5-Day">
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Special Instructions</label>
                <textarea id="print-wipe-instructions" rows="2" class="w-full p-2.5 border rounded-lg" placeholder="Optional special instructions for the lab..."></textarea>
            </div>
        </div>
    `, async () => {
        const selectedIds = Array.from(document.querySelectorAll('.print-wipe-sample-checkbox:checked')).map(cb => cb.value);
        if (selectedIds.length === 0) {
            showNotification('Please select at least one sample to print.', true);
            return false;
        }
        const selectedSamples = wipeSamples.filter(s => selectedIds.includes(s.id));
        const formData = {
            inspectorName: document.getElementById('print-wipe-inspector').value.trim(),
            inspectorEmail: document.getElementById('print-wipe-email').value.trim(),
            labNumber: document.getElementById('print-wipe-lab-number').value.trim(),
            lab: document.getElementById('print-wipe-lab').value.trim(),
            analysisType: document.getElementById('print-wipe-analysis').value,
            turnAroundTime: document.getElementById('print-wipe-turnaround').value.trim(),
            specialInstructions: document.getElementById('print-wipe-instructions').value.trim()
        };
        await printWipeSampleForm(currentProject, selectedSamples, formData);
    });

    setTimeout(() => {
        const cbs = document.querySelectorAll('.print-wipe-sample-checkbox');
        const selectAllBtn = document.getElementById('print-wipe-select-all');
        const selectNoneBtn = document.getElementById('print-wipe-select-none');
        selectAllBtn?.addEventListener('click', () => { cbs.forEach(cb => cb.checked = true); });
        selectNoneBtn?.addEventListener('click', () => { cbs.forEach(cb => cb.checked = false); });
    }, 50);
}

async function printWipeSampleForm(project, wipeSamples, formData = {}) {
    try {
        const DocxtemplaterClass = window.Docxtemplater || (typeof Docxtemplater !== 'undefined' ? Docxtemplater : null);
        const PizZipClass = window.PizZip || (typeof PizZip !== 'undefined' ? PizZip : null);
        if (!DocxtemplaterClass || !PizZipClass) {
            showNotification('Document generation library is not loaded. Please refresh the page.', true);
            return;
        }

        const formatDate = (dateString) => {
            if (!dateString) return '';
            const date = new Date(dateString + (dateString.includes('T') ? '' : 'T00:00:00'));
            if (isNaN(date.getTime())) return '';
            return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
        };

        const formInspectorName = formData.inspectorName || '';
        const sampleDates = wipeSamples.map(s => s.date).filter(Boolean);
        const uniqueDates = [...new Set(sampleDates)].sort();
        const dateCollected = uniqueDates.length > 1
            ? `${formatDate(uniqueDates[0])} - ${formatDate(uniqueDates[uniqueDates.length - 1])}`
            : (uniqueDates.length === 1 ? formatDate(uniqueDates[0]) : '');

        const samplesWipe = wipeSamples.map(sample => ({
            sampleID: sample.sampleId || sample.id || '',
            sampleType: formatWipeSampleTypeForCoc(sample.type),
            containmentName: resolveWipeContainmentName(sample, project),
            substrate: sample.substrate || '',
            component: sample.component || '',
            quantity: sample.squareFeet || '',
            buildingName: sample.buildingName || '',
            spaceName: sample.spaceName || '',
            locationComment: sample.locationComment || ''
        }));

        const templateData = {
            date: formatDate(getTodayLocal()),
            projectNumber: project.projectNumber || '',
            siteName: project.siteName || '',
            clientName: project.clientName || '',
            client: project.clientName || '',
            inspectorName: formInspectorName,
            dateCollected,
            analysisType: formData.analysisType || LEAD_ANALYSIS_OPTIONS[0],
            turnAroundTime: formData.turnAroundTime || '',
            spectialInstructions: formData.specialInstructions || '',
            inspectorEmail: formData.inspectorEmail || '',
            laboratory: formData.lab || '',
            samplesWipe,
            ...buildChainOfCustodyTemplateData(formData)
        };

        showNotification('Loading Lead Wipe template...');
        const templateName = 'Lead Wipe Template.docx';
        let arrayBuffer;
        if (window.electronAPI?.readTemplate) {
            const result = await window.electronAPI.readTemplate(templateName);
            if (!result.success) throw new Error(result.error || 'Failed to read template');
            const buf = result.data;
            arrayBuffer = buf instanceof ArrayBuffer ? buf : buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
        } else {
            const response = await fetch(`./templates/${templateName}?t=${Date.now()}`, { cache: 'no-store' });
            if (!response.ok) throw new Error(`Failed to load template: ${response.statusText}`);
            arrayBuffer = await response.arrayBuffer();
        }

        const zip = new PizZipClass(arrayBuffer);
        repairDocxPlaceholderTags(zip);
        const doc = new DocxtemplaterClass(zip, {
            paragraphLoop: true,
            linebreaks: true,
            delimiters: { start: '{', end: '}' },
            nullGetter: () => ''
        });
        doc.render(templateData);
        const outZip = doc.getZip();

        const blob = outZip.generate({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        });

        const fileName = `Lead_Wipe_COC_${project.projectNumber || 'Project'}_${formatDate(getTodayLocal()).replace(/\//g, '_')}.docx`;
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);
        showNotification('Lead wipe COC document generated successfully.');
    } catch (error) {
        console.error('Error generating lead wipe document:', error);
        const msg = String(error?.message || error || '');
        if (/duplicate open tag|duplicate close tag|TemplateError/i.test(msg) || error?.properties?.id?.includes?.('duplicate')) {
            showNotification('Lead wipe template has broken placeholders (often in the footer). Restart the app, then try again. If it persists, re-save templates/Lead Wipe Template.docx from the repo copy.', true);
        } else {
            showNotification('Failed to generate document. Check the console for details.', true);
        }
    }
}

function openAddMaterialToSpaceModal(buildingId, spaceId) {
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    const space = building?.spaces?.find(s => s.id === spaceId);
    if (!space) return;

    const materials = currentProject.materials || [];
    const hasMaterials = materials.length > 0;
    const defaultSelectedId = hasMaterials ? materials[0].id : NEW_MATERIAL_SELECT_VALUE;
    const defaultMaterial = hasMaterials ? materials[0] : null;

    const modal = createModal(`Add Material to ${escapeHtml(space.name)}`, `
        <div class="space-y-4 material-form">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="space-material-select">Material</label>
                <select id="space-material-select" class="w-full p-3 border rounded-lg bg-white">
                    ${buildSiteMaterialSelectOptionsHtml(materials, {
                        newLabel: 'New Material',
                        selectedId: defaultSelectedId
                    })}
                </select>
            </div>
            <div id="space-material-name-wrap"${hasMaterials ? ' style="display:none"' : ''}>
                <label class="block text-sm font-medium text-gray-700 mb-1" for="space-material-name">Material Name</label>
                <input type="text" id="space-material-name" class="w-full p-3 border rounded-lg" placeholder="e.g., 9x9 VAT">
            </div>
            ${buildMaterialQtyUnitRowHtml({
                qtyId: 'space-material-quantity',
                unitId: 'space-material-unit',
                qtyLabel: 'Quantity',
                qtyValue: '',
                selectedUnit: defaultMaterial?.unit || 'SF'
            })}
            <div id="space-custom-hazard-wrap"${hasMaterials ? ' style="display:none"' : ''}>
                ${buildMaterialHazardSelectorHtml('space-custom', 'asbestos')}
            </div>
        </div>
    `, () => {
        const selectedId = document.getElementById('space-material-select')?.value;
        const isNew = selectedId === NEW_MATERIAL_SELECT_VALUE;
        let name = document.getElementById('space-material-name').value.trim();
        let unit = document.getElementById('space-material-unit').value || 'SF';
        const quantity = parseFloat(document.getElementById('space-material-quantity').value) || 0;

        let siteMaterial = null;
        if (!isNew && selectedId) {
            siteMaterial = (currentProject.materials || []).find(m => m.id === selectedId) || null;
            if (siteMaterial) {
                name = siteMaterial.name;
                unit = siteMaterial.unit || unit;
            }
        } else if (name) {
            const customHazard = readMaterialHazardsFromForm('space-custom');
            siteMaterial = findOrCreateSiteMaterial(name, unit, quantity, customHazard);
            if (siteMaterial) {
                name = siteMaterial.name;
                unit = siteMaterial.unit || unit;
            }
        }

        if (!name) {
            alert('Please select or enter a material');
            return false;
        }

        if (siteMaterial && quantity > (Number(siteMaterial.totalQuantity) || 0)) {
            siteMaterial.totalQuantity = quantity;
        }

        if (!space.materials) space.materials = [];
        space.materials.push({
            id: generateId(),
            materialId: siteMaterial?.id || null,
            name,
            quantity,
            unit
        });
        saveCurrentProject();
        renderProject();
    });

    wireMaterialSelectToggle(modal, {
        selectId: 'space-material-select',
        nameWrapId: 'space-material-name-wrap',
        nameInputId: 'space-material-name',
        hazardWrapId: 'space-custom-hazard-wrap',
        unitId: 'space-material-unit',
        // Space quantity is assignment-specific; only inherit unit from the site material.
        syncExistingFields: true,
        quantityId: null
    });
}

function deleteMaterialFromSpace(buildingId, spaceId, materialId) {
    const building = currentProject.buildings?.find(b => b.id === buildingId);
    const space = building?.spaces?.find(s => s.id === spaceId);
    if (space) {
        space.materials = space.materials.filter(m => m.id !== materialId);
        saveCurrentProject();
        renderProject();
    }
}

// ============================================
// VISUAL INSPECTION MODAL
// ============================================

/**
 * Opens a Visual Inspection Modal for Pre-Start or Final inspections
 * @param {string} inspectionType - 'Pre-Start' or 'Final'
 * @param {string} containmentName - Name of the containment
 * @param {object|null} existingInspection - When set, opens in edit mode with fields pre-filled
 * @returns {Promise<{passed: boolean, comments: string, inspectorName: string, regulatedArea?: boolean, date?: string}|null>}
 */
function openVisualInspectionModal(inspectionType, containmentName, existingInspection = null) {
    const isPreStartInspection = inspectionType === 'Pre-Start';
    const isEdit = !!existingInspection;
    const inspectionTitle = isEdit
        ? `Edit ${inspectionType} Visual Inspection`
        : (inspectionType === 'Pre-Start'
            ? 'Pre-Start Visual Inspection'
            : 'Final Visual Inspection');
    const existingFailed = existingInspection && existingInspection.passed === false;
    const existingDate = existingInspection?.date || (typeof getTodayLocal === 'function' ? getTodayLocal() : '');
    const existingInspector = existingInspection?.inspectorName
        || ((typeof getInspectorProfile === 'function' ? getInspectorProfile() : {}).name || '');
    const existingComments = existingInspection?.comments || '';
    const existingRegulated = !!existingInspection?.regulatedArea;

    return new Promise((resolve) => {
        closeAllModals();
        const modal = document.createElement('div');
        modal.className = 'modal active';

        modal.innerHTML = `
            <div class="modal-content" style="max-width: 640px;">
                <h3>${inspectionTitle}</h3>
                <form id="visual-inspection-form" class="space-y-4">
                    <p class="text-sm text-gray-600" style="margin-top:0;">Containment: ${escapeHtml(getContainmentDisplayName(containmentName || 'Containment'))}</p>
                    <div>
                        <label for="visual-inspection-inspector" class="block text-sm font-medium text-gray-700 mb-1">Inspector Name</label>
                        <input type="text" id="visual-inspection-inspector" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" placeholder="Enter inspector name" value="${escapeHtml(existingInspector)}" required>
                    </div>
                    <div>
                        <label for="visual-inspection-date" class="block text-sm font-medium text-gray-700 mb-1">Inspection Date</label>
                        <input type="date" id="visual-inspection-date" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" value="${escapeHtml(existingDate)}">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Findings</label>
                        <div class="space-y-2 mt-2">
                            ${buildModalRadioRow('visual-inspection-pass', 'visual-inspection-finding', 'pass', '<span class="text-sm font-medium text-green-700">Pass</span>', !existingFailed)}
                            ${buildModalRadioRow('visual-inspection-fail', 'visual-inspection-finding', 'fail', '<span class="text-sm font-medium text-red-700">Fail</span>', existingFailed)}
                        </div>
                    </div>
                    ${isPreStartInspection ? `
                    <div class="notice-box notice-box--warn">
                        ${buildModalCheckboxRow(
                            'visual-inspection-regulated-area',
                            '',
                            existingRegulated ? 'checked' : '',
                            '<span class="modal-check-title">Regulated Area</span><span class="modal-check-subtitle">Check this if the containment is a regulated area. Negative pressure readings will not be required for daily logs, and clearance air samples will not be automatically created.</span>'
                        )}
                    </div>
                    ` : ''}
                    <div>
                        <label for="visual-inspection-comments" class="block text-sm font-medium text-gray-700 mb-1">Comments</label>
                        <textarea id="visual-inspection-comments" rows="4" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" placeholder="Enter inspection comments...">${escapeHtml(existingComments)}</textarea>
                    </div>
                </form>
                <div class="modal-footer">
                    <button type="button" class="btn btn-secondary modal-cancel-btn" id="visual-inspection-cancel-btn">Cancel</button>
                    <button type="submit" form="visual-inspection-form" class="btn btn-primary modal-save-btn">${isEdit ? 'Save Changes' : 'Save Inspection'}</button>
                </div>
            </div>
        `;

        document.body.appendChild(modal);

        const cancelBtn = modal.querySelector('#visual-inspection-cancel-btn');
        const form = modal.querySelector('#visual-inspection-form');

        const closeModal = () => modal.remove();

        const handleCancel = () => {
            resolve(null); // null indicates cancellation
            closeModal();
        };

        cancelBtn.addEventListener('click', handleCancel);
        // Track mouse down position to prevent closing when dragging from inside modal
        let mouseDownOnBackdrop = false;
        
        modal.addEventListener('mousedown', (e) => {
            mouseDownOnBackdrop = (e.target === modal);
        });
        
        modal.addEventListener('click', (event) => {
            if (event.target === modal && mouseDownOnBackdrop) {
                handleCancel();
            }
            mouseDownOnBackdrop = false;
        });

        form.addEventListener('submit', (e) => {
            e.preventDefault();
            const finding = form.querySelector('input[name="visual-inspection-finding"]:checked')?.value;
            const comments = form.querySelector('#visual-inspection-comments').value.trim();
            const inspectorName = form.querySelector('#visual-inspection-inspector').value.trim();
            const inspectionDate = form.querySelector('#visual-inspection-date').value;
            const regulatedAreaCheckbox = form.querySelector('#visual-inspection-regulated-area');
            const isRegulatedArea = regulatedAreaCheckbox ? regulatedAreaCheckbox.checked : false;

            if (!finding) {
                showNotification('Please select a finding (Pass or Fail).', true);
                return;
            }
            if (!inspectorName) {
                showNotification('Please enter an inspector name.', true);
                return;
            }

            resolve({
                passed: finding === 'pass',
                comments: comments || '',
                inspectorName: inspectorName,
                date: inspectionDate || (typeof getTodayLocal === 'function' ? getTodayLocal() : ''),
                regulatedArea: isRegulatedArea
            });
            closeModal();
        });
    });
}

// ============================================
// CLEARANCE AIR SAMPLES
// ============================================

/**
 * Create 5 clearance air samples for a containment when transitioning to Containment Clearance
 * Only for non-regulated areas. Sets containmentId (dropdown) instead of location text.
 */
function createClearanceAirSamples(containment, inspectionData) {
    const existingSamples = currentProject.airSamples || [];

    // Auto-generated samples: default date to day after creation (inspector can change in sample details)
    const defaultSampleDate = getTomorrowLocal();
    const containmentId = containment?.id || '';
    const containmentName = (containment?.name && containment.name.trim()) ? containment.name.trim() : 'Unknown Containment';
    const clearanceSampleSetId = 'set_' + generateId();

    // Create 5 clearance samples - use containment dropdown, not location text
    for (let i = 1; i <= 5; i++) {
        const sampleId = getNextAirSampleId('Clearance', 'asbestos');
        const newSample = {
            id: generateId(),
            sampleId: sampleId,
            type: 'Clearance',
            hazardType: 'asbestos',
            date: defaultSampleDate,
            startTime: '',
            stopTime: '',
            startFlowRate: '',
            stopFlowRate: '',
            containmentId: containmentId,
            containmentName: containmentName,
            location: '',
            comments: '',
            inspectorName: inspectionData?.inspectorName || '',
            createdAt: Date.now(),
            autoCreated: true,
            sampleSetId: clearanceSampleSetId
        };
        existingSamples.push(newSample);
    }

    currentProject.airSamples = existingSamples;
    console.log(`Created 5 clearance air samples for containment: ${containmentName}`);
}

/**
 * Create 1 clearance wipe sample when transitioning to Containment Clearance (lead projects).
 */
function createClearanceWipeSample(containment, inspectionData) {
    if (!currentProject.wipeSamples) currentProject.wipeSamples = [];
    const { buildingName, spaceName } = getWipeContextFromContainment(containment);
    const containmentId = containment?.id || '';
    const containmentName = (containment?.name && containment.name.trim()) ? containment.name.trim() : 'Unknown Containment';
    const newSample = {
        id: generateId(),
        sampleId: getNextWipeSampleId(),
        type: 'Clearance',
        containmentId,
        containmentName,
        buildingName,
        spaceName,
        substrate: '',
        component: '',
        squareFeet: '',
        locationComment: '',
        date: getTomorrowLocal(),
        inspectorName: inspectionData?.inspectorName || '',
        autoCreated: true,
        createdAt: Date.now()
    };
    currentProject.wipeSamples.push(newSample);
    console.log(`Created clearance wipe sample for containment: ${containmentName}`);
}

/**
 * Create 1 pre-start wipe sample for Washoe CSD lead projects at containment creation.
 */
function createPreAbatementWipeSample(containment, inspectorName) {
    if (!currentProject.wipeSamples) currentProject.wipeSamples = [];
    const { buildingName, spaceName } = getWipeContextFromContainment(containment);
    const containmentId = containment?.id || '';
    const containmentName = (containment?.name && containment.name.trim()) ? containment.name.trim() : 'Unknown Containment';
    const newSample = {
        id: generateId(),
        sampleId: getNextWipeSampleId(),
        type: 'Pre-Start Wipe Sample',
        containmentId,
        containmentName,
        buildingName,
        spaceName,
        substrate: '',
        component: '',
        squareFeet: '',
        locationComment: '',
        date: getTodayLocal(),
        inspectorName: inspectorName || '',
        autoCreated: true,
        createdAt: Date.now()
    };
    currentProject.wipeSamples.push(newSample);
    console.log(`Created pre-start wipe sample for containment: ${containmentName}`);
}

function buildModalCheckboxRow(id, inputClass, extraAttrs, labelHtml, rowClass = '', labelClass = '') {
    const inputCls = inputClass ? ` class="${inputClass}"` : '';
    return `<div class="modal-check-row ${rowClass}">
        <input type="checkbox" id="${id}"${inputCls} ${extraAttrs}>
        <label for="${id}" class="modal-check-label ${labelClass}">${labelHtml}</label>
    </div>`;
}

function buildModalRadioRow(id, name, value, labelHtml, checked = false, rowClass = '') {
    return `<div class="modal-check-row ${rowClass}">
        <input type="radio" id="${id}" name="${name}" value="${value}" class="h-4 w-4" ${checked ? 'checked' : ''}>
        <label for="${id}" class="modal-check-label">${labelHtml}</label>
    </div>`;
}

function buildModalSelectionOption(id, checkboxClass, valueAttr, checked, titleHtml, subtitleHtml = '') {
    const sub = subtitleHtml ? `<span class="modal-check-subtitle">${subtitleHtml}</span>` : '';
    const label = `<span class="modal-check-title">${titleHtml}</span>${sub}`;
    const attrs = valueAttr !== undefined && valueAttr !== null && valueAttr !== ''
        ? `value="${escapeHtml(String(valueAttr))}" ${checked ? 'checked' : ''}`
        : (checked ? 'checked' : '');
    return `<div class="modal-selection-option">${buildModalCheckboxRow(id, checkboxClass, attrs, label)}</div>`;
}

function getContainmentMaterialAllocations(buildingId, excludeContainmentId = null) {
    const map = new Map();
    (currentProject.containments || []).forEach(c => {
        if (excludeContainmentId && c.id === excludeContainmentId) return;
        if (buildingId && c.buildingId !== buildingId) return;
        (c.spaces || []).forEach(cs => {
            const spaceName = cs.spaceName || cs.name;
            if (!spaceName) return;
            (cs.materials || []).forEach(mat => {
                if (!mat.name) return;
                const key = `${spaceName}::${mat.name}`;
                map.set(key, (map.get(key) || 0) + (parseFloat(mat.quantity) || 0));
            });
        });
    });
    return map;
}

function readContainmentSpacesFromPicker(listSelector, building, excludeContainmentId = null) {
    const materialAllocations = getContainmentMaterialAllocations(building.id, excludeContainmentId);
    const listEl = document.querySelector(listSelector);
    if (!listEl) {
        return { ok: false, error: 'Spaces list not found.' };
    }

    const selectedSpaces = [];
    const selectedSpaceCheckboxes = listEl.querySelectorAll('.containment-space-cb:checked');
    if (selectedSpaceCheckboxes.length === 0) {
        return { ok: false, error: 'Please select at least one space for this containment.' };
    }

    for (const checkbox of selectedSpaceCheckboxes) {
        const spaceId = checkbox.dataset.spaceId;
        const spaceName = checkbox.dataset.spaceName || '';
        const space = building.spaces?.find(s => s.id === spaceId);
        if (!space) continue;

        const matCbs = listEl.querySelectorAll(
            `.containment-material-cb[data-space-id="${CSS.escape(spaceId)}"]:checked`
        );
        const selectedMaterials = [];

        for (const mc of matCbs) {
            const idx = parseInt(mc.dataset.materialIndex, 10);
            const m = (space.materials || [])[idx];
            if (!m) continue;

            const row = mc.closest('.modal-check-row');
            const qtyInput = row?.querySelector('.containment-material-qty');
            const qty = parseFloat(qtyInput?.value);
            const spaceQty = parseFloat(m.quantity) || 0;
            const key = `${spaceName}::${m.name}`;
            const allocatedElsewhere = materialAllocations.get(key) || 0;
            const maxAllowed = Math.max(0, spaceQty - allocatedElsewhere);

            if (!Number.isFinite(qty) || qty <= 0) {
                return {
                    ok: false,
                    error: `Enter a quantity greater than 0 for ${m.name} in ${space.name}.`
                };
            }
            if (qty > maxAllowed + 0.0001) {
                return {
                    ok: false,
                    error: `${m.name} in ${space.name} cannot exceed ${maxAllowed} ${displayUnit(m.unit)} available for this containment.`
                };
            }

            selectedMaterials.push({
                materialId: m.materialId || null,
                name: m.name,
                quantity: qty,
                unit: m.unit || ''
            });
        }

        selectedSpaces.push({
            id: space.id,
            spaceName: space.name,
            name: space.name,
            materials: selectedMaterials
        });
    }

    const materialsMap = new Map();
    selectedSpaces.forEach(sp => {
        (sp.materials || []).forEach(mat => {
            const key = `${mat.name}_${mat.unit}`;
            if (!materialsMap.has(key)) {
                materialsMap.set(key, {
                    materialId: mat.materialId || null,
                    materialName: mat.name,
                    name: mat.name,
                    totalQuantity: 0,
                    quantity: 0,
                    unit: mat.unit
                });
            }
            const existing = materialsMap.get(key);
            existing.totalQuantity += parseFloat(mat.quantity) || 0;
            existing.quantity += parseFloat(mat.quantity) || 0;
            if (mat.materialId && !existing.materialId) {
                existing.materialId = mat.materialId;
            }
        });
    });

    const aggregatedMaterials = Array.from(materialsMap.values());
    if (aggregatedMaterials.length === 0) {
        return { ok: false, error: 'Please assign at least one material to this containment.' };
    }

    return { ok: true, selectedSpaces, aggregatedMaterials };
}

function buildContainmentSpacePickerCard(space, options = {}) {
    const {
        isInOther = false,
        otherContainments = [],
        isSpaceChecked = false,
        preselMatMap = null,
        materialAllocations = null,
        defaultAllMaterialsChecked = true
    } = options;

    const warningBadge = isInOther
        ? `<span class="modal-check-warn" title="Already in: ${escapeHtml(otherContainments.join(', '))}">⚠️ In ${otherContainments.length} containment${otherContainments.length > 1 ? 's' : ''}</span>`
        : '';

    const spaceCbId = `containment-space-cb-${space.id}`;
    const spaceLabel = `<span class="modal-check-title">${escapeHtml(space.name)}</span>${warningBadge}`;

    let materialsHtml;
    if (!(space.materials || []).length) {
        materialsHtml = '<p class="modal-check-sublist-empty">No materials assigned</p>';
    } else {
        materialsHtml = `<div class="modal-check-sublist" data-space-id="${escapeHtml(space.id)}">${
            (space.materials || []).map((m, idx) => {
                const spaceQty = parseFloat(m.quantity) || 0;
                const allocKey = `${space.name}::${m.name}`;
                const allocatedElsewhere = materialAllocations?.get(allocKey) || 0;
                const remaining = Math.max(0, spaceQty - allocatedElsewhere);
                const preselQty = preselMatMap?.get(m.name);
                const isPreselected = isSpaceChecked && preselMatMap?.has(m.name);
                const isFullyAllocated = remaining <= 0 && !isPreselected;
                const isMatChecked = isPreselected
                    || (!isSpaceChecked && defaultAllMaterialsChecked && remaining > 0)
                    || false;
                const defaultQty = preselQty != null
                    ? preselQty
                    : (remaining > 0 ? remaining : spaceQty);
                const matCbId = `containment-mat-cb-${space.id}-${idx}`;
                const qtyValue = isMatChecked ? defaultQty : (remaining > 0 ? remaining : '');
                const pill = `<span class="modal-check-pill">
                    <span class="modal-check-pill-name">${escapeHtml(m.name)}</span>
                    <span class="modal-check-pill-sep" aria-hidden="true">\u00b7</span>
                    <span class="modal-check-pill-qty-wrap">
                        <input type="number" class="containment-material-qty" value="${qtyValue !== '' ? qtyValue : ''}"
                            min="0" step="any" max="${remaining > 0 ? remaining : spaceQty}"
                            data-space-qty="${spaceQty}" data-remaining="${remaining}"
                            title="Quantity for this containment"
                            ${isMatChecked ? '' : 'disabled'}>
                        <span class="modal-check-pill-unit">${escapeHtml(displayUnit(m.unit))}</span>
                    </span>
                    <span class="modal-check-pill-avail">of ${spaceQty.toLocaleString()} ${escapeHtml(displayUnit(m.unit))}</span>
                </span>`;
                return buildModalCheckboxRow(
                    matCbId,
                    'containment-material-cb',
                    `data-space-id="${escapeHtml(space.id)}" data-material-name="${escapeHtml(m.name)}" data-material-index="${idx}" data-max-quantity="${spaceQty}" ${isMatChecked ? 'checked' : ''} ${isFullyAllocated ? 'disabled' : ''}`,
                    pill,
                    isFullyAllocated ? 'modal-check-row--fully-assigned' : ''
                );
            }).join('')
        }</div>`;
    }

    return `
        <div class="modal-selection-item${isInOther ? ' modal-selection-item--warn' : ''}">
            ${buildModalCheckboxRow(
                spaceCbId,
                'containment-space-cb',
                `data-space-id="${escapeHtml(space.id)}" data-space-name="${escapeHtml(space.name)}" ${isSpaceChecked ? 'checked' : ''}`,
                spaceLabel,
                '',
                'modal-check-label--strong'
            )}
            ${materialsHtml}
        </div>`;
}

function wireContainmentSpacePickerList(spacesList, materialAllocations) {
    const syncMaterialRow = (mc) => {
        const row = mc.closest('.modal-check-row');
        const qtyInput = row?.querySelector('.containment-material-qty');
        if (!qtyInput) return;

        const sid = mc.dataset.spaceId;
        const spaceCb = spacesList.querySelector(`.containment-space-cb[data-space-id="${sid}"]`);
        const spaceName = spaceCb?.dataset.spaceName || '';
        const matName = mc.dataset.materialName || '';
        const spaceQty = parseFloat(mc.dataset.maxQuantity) || parseFloat(qtyInput.dataset.spaceQty) || 0;
        const allocated = materialAllocations?.get(`${spaceName}::${matName}`) || 0;
        const remaining = Math.max(0, spaceQty - allocated);

        qtyInput.disabled = !mc.checked;
        qtyInput.max = remaining > 0 ? remaining : spaceQty;
        qtyInput.dataset.remaining = String(remaining);

        if (mc.checked) {
            const current = parseFloat(qtyInput.value);
            if (!Number.isFinite(current) || current <= 0) {
                qtyInput.value = remaining > 0 ? remaining : '';
            } else if (current > remaining && remaining >= 0) {
                qtyInput.value = remaining;
            }
        }
    };

    spacesList.querySelectorAll('.containment-material-cb').forEach(mc => {
        mc.addEventListener('change', () => syncMaterialRow(mc));
    });

    spacesList.querySelectorAll('.containment-space-cb').forEach(cb => {
        cb.addEventListener('change', () => {
            const sid = cb.dataset.spaceId;
            const spaceName = cb.dataset.spaceName || '';
            spacesList.querySelectorAll(`.containment-material-cb[data-space-id="${sid}"]`).forEach(mc => {
                if (cb.checked) {
                    const matName = mc.dataset.materialName || '';
                    const spaceQty = parseFloat(mc.dataset.maxQuantity) || 0;
                    const allocated = materialAllocations?.get(`${spaceName}::${matName}`) || 0;
                    const remaining = Math.max(0, spaceQty - allocated);
                    if (!mc.disabled) {
                        mc.checked = remaining > 0;
                    }
                } else {
                    mc.checked = false;
                }
                syncMaterialRow(mc);
            });
        });
    });

    spacesList.querySelectorAll('.containment-material-qty').forEach(input => {
        ['click', 'mousedown'].forEach(evt => {
            input.addEventListener(evt, e => e.stopPropagation());
        });
        input.addEventListener('focus', () => {
            const mc = input.closest('.modal-check-row')?.querySelector('.containment-material-cb');
            if (mc && !mc.disabled && !mc.checked) {
                mc.checked = true;
                syncMaterialRow(mc);
            }
        });
    });

    spacesList.querySelectorAll('.containment-material-cb').forEach(syncMaterialRow);
}

function openAddContainmentModal() {
    // Get all buildings and spaces for selection
    const buildingOptions = (currentProject.buildings || []).map(b => 
        `<option value="${b.id}">${escapeHtml(b.name)}</option>`
    ).join('');
    
    const modalContent = `
        <div class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Containment Name</label>
                <div class="containment-name-wrap">
                    <input type="text" id="new-containment-name" class="containment-name-input" placeholder="e.g., North" autocomplete="off">
                    <span id="new-containment-suffix" class="containment-name-suffix" style="display:none;"> Containment</span>
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Building</label>
                <select id="new-containment-building" class="w-full p-3 border rounded-lg bg-white">
                    <option value="">-- Select a building --</option>
                    ${buildingOptions}
                </select>
            </div>
            <div id="new-containment-spaces-section" class="hidden">
                <label class="block text-sm font-medium text-gray-700 mb-2">Select Spaces</label>
                <div id="new-containment-spaces-list" class="modal-selection-box max-h-64 overflow-y-auto">
                    <p class="text-sm text-gray-500">Select a building first</p>
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Stage</label>
                <select id="new-containment-stage" class="w-full p-3 border rounded-lg bg-white">
                    <option value="Containment Preparation">Containment Preparation</option>
                    <option value="Active Abatement">Active Abatement</option>
                    <option value="Containment Clearance">Containment Clearance</option>
                    <option value="Containment Teardown">Containment Teardown</option>
                    <option value="Abatement Completed">Abatement Completed</option>
                </select>
            </div>
        </div>
    `;
    
    const modal = createModal('Add Containment', modalContent, () => {
        const name = document.getElementById('new-containment-name').value.trim();
        if (!name) {
            alert('Please enter a containment name');
            return false;
        }
        
        const buildingId = document.getElementById('new-containment-building').value;
        const building = currentProject.buildings?.find(b => b.id === buildingId);
        
        if (!building) {
            alert('Please select a building');
            return false;
        }
        setLastBuildingId(currentProject.id, buildingId);

        const pickerResult = readContainmentSpacesFromPicker('#new-containment-spaces-list', building);
        if (!pickerResult.ok) {
            alert(pickerResult.error);
            return false;
        }
        const { selectedSpaces, aggregatedMaterials } = pickerResult;

        const initialStage = document.getElementById('new-containment-stage').value;
        
        if (!currentProject.containments) currentProject.containments = [];
        const newContainment = {
            id: generateId(),
            name,
            buildingId,
            buildingName: building.name || '',
            stage: initialStage,
            regulatedArea: false,
            spaces: selectedSpaces,
            materials: aggregatedMaterials,
            dailyLogs: [],
            visualInspections: [],
            workerRoster: [],
            stageHistory: [{
                stage: initialStage,
                changedAt: Date.now(),
                previousStage: null
            }],
            createdAt: Date.now()
        };
        currentProject.containments.push(newContainment);

        const containmentHazards = getContainmentMaterialHazards(newContainment);
        if (containmentHazards.hasLead && isWashoeClient(currentProject.clientName)
            && initialStage === STAGE_CONTAINMENT_PREPARATION) {
            const inspectorName = typeof getInspectorProfile === 'function' ? (getInspectorProfile().name || '') : '';
            createPreAbatementWipeSample(newContainment, inspectorName);
        }

        saveCurrentProject();
        renderProject();
    });
    
    // Add event listener for building selection and ghost suffix (inline, next to typed text)
    setTimeout(() => {
        wireContainmentNameSuffix('new-containment-name', 'new-containment-suffix');
        const buildingSelect = document.getElementById('new-containment-building');
        if (buildingSelect) {
            buildingSelect.addEventListener('change', function() {
                if (this.value) setLastBuildingId(currentProject.id, this.value);
                const buildingId = this.value;
                const spacesSection = document.getElementById('new-containment-spaces-section');
                const spacesList = document.getElementById('new-containment-spaces-list');
                
                if (!buildingId) {
                    spacesSection.classList.add('hidden');
                    return;
                }
                
                const building = currentProject.buildings?.find(b => b.id === buildingId);
                if (!building || !building.spaces || building.spaces.length === 0) {
                    spacesList.innerHTML = '<p class="text-sm text-gray-500">No spaces available for this building.</p>';
                    spacesSection.classList.remove('hidden');
                    return;
                }
                
                // Check which spaces are already in other containments
                const spacesInOtherContainments = new Map();
                (currentProject.containments || []).forEach(containment => {
                    if (containment.buildingId === buildingId) {
                        (containment.spaces || []).forEach(space => {
                            const spaceName = space.spaceName || space.name;
                            if (spaceName) {
                                if (!spacesInOtherContainments.has(spaceName)) {
                                    spacesInOtherContainments.set(spaceName, []);
                                }
                                spacesInOtherContainments.get(spaceName).push(containment.name || 'Unnamed');
                            }
                        });
                    }
                });
                
                const materialAllocations = getContainmentMaterialAllocations(buildingId);

                spacesList.innerHTML = building.spaces.map(space => {
                    const isInOther = spacesInOtherContainments.has(space.name);
                    const otherContainments = isInOther ? spacesInOtherContainments.get(space.name) : [];
                    return buildContainmentSpacePickerCard(space, {
                        isInOther,
                        otherContainments,
                        isSpaceChecked: false,
                        materialAllocations,
                        defaultAllMaterialsChecked: false
                    });
                }).join('');

                wireContainmentSpacePickerList(spacesList, materialAllocations);

                spacesSection.classList.remove('hidden');
            });
            // After the listener, so the dispatched change renders the spaces.
            applyLastBuildingSelection(buildingSelect);
        }
    }, 100);
}

// ============================================
// CONTAINMENT VISUAL INSPECTION HELPERS
// ============================================

function getStageAfterPassedInspection(inspectionType) {
    if (inspectionType === 'Pre-Start') return STAGE_ACTIVE_ABATEMENT;
    if (inspectionType === 'Final') return STAGE_CONTAINMENT_CLEARANCE;
    return null;
}

function getStageBeforePassedInspection(inspectionType) {
    if (inspectionType === 'Pre-Start') return STAGE_CONTAINMENT_PREPARATION;
    if (inspectionType === 'Final') return STAGE_ACTIVE_ABATEMENT;
    return null;
}

function formatVisualInspectionDateDisplay(dateStr) {
    if (!dateStr) return '';
    const d = new Date(dateStr + (String(dateStr).includes('T') ? '' : 'T00:00:00'));
    if (Number.isNaN(d.getTime())) return dateStr;
    return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

function buildContainmentVisualInspectionsHtml(visualInspections) {
    if (!visualInspections || visualInspections.length === 0) return '';
    return `<div class="containment-vi-history">
            <label class="block font-medium text-gray-500 uppercase tracking-wide containment-vi-history-label">Visual Inspections</label>
            <div class="containment-vi-grid">
            ${visualInspections.map((vi, idx) => {
                const passClass = vi.passed ? 'containment-vi-card--pass' : 'containment-vi-card--fail';
                const passText = vi.passed ? 'Pass' : 'Fail';
                const dateLabel = formatVisualInspectionDateDisplay(vi.date || '');
                return `<div class="containment-vi-card ${passClass}">
                    <div class="containment-vi-card-head">
                        <div class="containment-vi-card-title">
                            <span class="font-medium">${escapeHtml(vi.type || '')} Visual</span>
                            <span class="containment-vi-card-result">${passText}</span>
                        </div>
                        <div class="containment-vi-card-actions">
                            <button type="button" class="btn-ghost small containment-vi-edit-btn" data-vi-edit data-vi-index="${idx}" title="Edit visual inspection">${MODAL_ICON_PENCIL}<span>Edit</span></button>
                            <button type="button" class="btn-ghost small danger containment-vi-delete-btn" data-vi-delete data-vi-index="${idx}" title="Delete visual inspection">${MODAL_ICON_TRASH}<span>Delete</span></button>
                        </div>
                    </div>
                    <div class="containment-vi-card-meta">
                        ${dateLabel ? `<span>${escapeHtml(dateLabel)}</span>` : ''}
                        ${vi.inspectorName ? `<span>${escapeHtml(vi.inspectorName)}</span>` : ''}
                    </div>
                    ${vi.comments ? `<p class="containment-vi-card-comments">${escapeHtml(vi.comments)}</p>` : ''}
                </div>`;
            }).join('')}
            </div>
        </div>`;
}

function revertContainmentStageAfterInspectionDelete(containment, removedInspection) {
    if (!containment || !removedInspection?.passed) return false;
    const afterStage = getStageAfterPassedInspection(removedInspection.type);
    const beforeStage = getStageBeforePassedInspection(removedInspection.type);
    if (!afterStage || !beforeStage) return false;

    const current = normalizeStage(containment.stage);
    const currentIdx = ALL_STAGES.indexOf(current);
    const afterIdx = ALL_STAGES.indexOf(afterStage);
    if (currentIdx < afterIdx) return false;

    containment.stage = beforeStage;
    const hist = [...(containment.stageHistory || [])];
    for (let i = hist.length - 1; i >= 0; i--) {
        if (normalizeStage(hist[i].stage) === afterStage) {
            hist.splice(i, 1);
            break;
        }
    }
    containment.stageHistory = hist;
    return true;
}

function wireContainmentVisualInspectionActions(containmentId) {
    document.querySelectorAll('[data-vi-edit]').forEach(btn => {
        btn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const idx = parseInt(btn.dataset.viIndex, 10);
            const containment = currentProject.containments?.find(c => c.id === containmentId);
            const vi = containment?.visualInspections?.[idx];
            if (!containment || !vi) return;

            const result = await openVisualInspectionModal(vi.type, containment.name, vi);
            if (!result) {
                openEditContainmentModal(containmentId);
                return;
            }

            containment.visualInspections[idx] = {
                ...vi,
                passed: result.passed,
                comments: result.comments || '',
                inspectorName: result.inspectorName || '',
                date: result.date || vi.date || getTodayLocal()
            };
            if (vi.type === 'Pre-Start' && result.regulatedArea !== undefined) {
                containment.regulatedArea = !!result.regulatedArea;
            }
            containment.updatedAt = Date.now();
            saveCurrentProject();
            renderProject();
            openEditContainmentModal(containmentId);
        });
    });

    document.querySelectorAll('[data-vi-delete]').forEach(btn => {
        btn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            const idx = parseInt(btn.dataset.viIndex, 10);
            const containment = currentProject.containments?.find(c => c.id === containmentId);
            const removed = containment?.visualInspections?.[idx];
            if (!containment || !removed) return;

            const label = `${removed.type || 'Visual'} inspection`;
            if (!confirm(`Delete this ${label}? The containment stage will be reverted if this inspection advanced it.`)) {
                return;
            }

            const inspections = [...(containment.visualInspections || [])];
            inspections.splice(idx, 1);
            containment.visualInspections = inspections;
            const reverted = revertContainmentStageAfterInspectionDelete(containment, removed);
            containment.updatedAt = Date.now();
            saveCurrentProject();
            renderProject();
            if (reverted) {
                showNotification(`Visual inspection deleted. Stage reverted to ${containment.stage}.`, false);
            } else {
                showNotification('Visual inspection deleted.', false);
            }
            openEditContainmentModal(containmentId);
        });
    });
}

function openEditContainmentModal(containmentId) {
    const containment = currentProject.containments?.find(c => c.id === containmentId);
    if (!containment) return;
    
    // Normalize old abbreviated stage to full name
    const currentStage = normalizeStage(containment.stage);
    
    // Get preselected space names
    const preselectedSpaceNames = new Set((containment.spaces || []).map(s => s.spaceName || s.name || s.id));
    // Map of space name -> Map of material name -> quantity for this containment
    const preselectedMaterialsBySpace = new Map();
    (containment.spaces || []).forEach(s => {
        const key = s.spaceName || s.name || s.id;
        if (!key) return;
        const matMap = new Map();
        (s.materials || []).forEach(m => {
            if (m.name) matMap.set(m.name, parseFloat(m.quantity) || 0);
        });
        preselectedMaterialsBySpace.set(key, matMap);
    });
    
    const buildingOptions = (currentProject.buildings || []).map(b => 
        `<option value="${b.id}" ${b.id === containment.buildingId ? 'selected' : ''}>${escapeHtml(b.name)}</option>`
    ).join('');
    
    // Regulated area can be toggled in edit; Pre-Start inspection can also set it on stage change
    const regulatedAreaField = `
        <div class="notice-box notice-box--warn">
            ${buildModalCheckboxRow(
                'edit-containment-regulated-area',
                '',
                containment.regulatedArea ? 'checked' : '',
                '<span class="modal-check-title">Regulated Area</span><span class="modal-check-subtitle">Check this if the containment is a regulated area. Negative pressure readings will not be required for daily logs, and clearance air samples will not be automatically created.</span>'
            )}
        </div>`;
    
    const inspectionsHtml = buildContainmentVisualInspectionsHtml(containment.visualInspections);
    const hasInspections = (containment.visualInspections || []).length > 0;
    
    const modalContent = `
        <div class="space-y-4${hasInspections ? ' containment-edit-body--wide' : ''}">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Containment Name</label>
                <div class="containment-name-wrap">
                    <input type="text" id="edit-containment-name" class="containment-name-input" value="${escapeHtml(containment.name)}" autocomplete="off">
                    <span id="edit-containment-suffix" class="containment-name-suffix" style="display:none;"> Containment</span>
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Building</label>
                <select id="edit-containment-building" class="w-full p-3 border rounded-lg bg-white">
                    <option value="">-- Select a building --</option>
                    ${buildingOptions}
                </select>
            </div>
            <div id="edit-containment-spaces-section" class="${containment.buildingId ? '' : 'hidden'}">
                <label class="block text-sm font-medium text-gray-700 mb-2">Select Spaces</label>
                <div id="edit-containment-spaces-list" class="modal-selection-box max-h-64 overflow-y-auto">
                    ${containment.buildingId ? '<p class="text-sm text-gray-500">Loading spaces...</p>' : '<p class="text-sm text-gray-500">Select a building first</p>'}
                </div>
            </div>
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Stage</label>
                <select id="edit-containment-stage" class="w-full p-3 border rounded-lg bg-white">
                    <option value="${STAGE_CONTAINMENT_PREPARATION}" ${currentStage === STAGE_CONTAINMENT_PREPARATION ? 'selected' : ''}>Containment Preparation</option>
                    <option value="${STAGE_ACTIVE_ABATEMENT}" ${currentStage === STAGE_ACTIVE_ABATEMENT ? 'selected' : ''}>Active Abatement</option>
                    <option value="${STAGE_CONTAINMENT_CLEARANCE}" ${currentStage === STAGE_CONTAINMENT_CLEARANCE ? 'selected' : ''}>Containment Clearance</option>
                    <option value="${STAGE_CONTAINMENT_TEARDOWN}" ${currentStage === STAGE_CONTAINMENT_TEARDOWN ? 'selected' : ''}>Containment Teardown</option>
                    <option value="${STAGE_ABATEMENT_COMPLETED}" ${currentStage === STAGE_ABATEMENT_COMPLETED ? 'selected' : ''}>Abatement Completed</option>
                </select>
            </div>
            ${regulatedAreaField}
            ${inspectionsHtml}
            <div id="edit-containment-status-msg" class="hidden text-sm font-medium p-2 rounded"></div>
        </div>
    `;
    
    // We use createModal but override the save to handle async visual inspection flow
    // createModal's onSave returning false keeps modal open
    const modal = createModal('Edit Containment', modalContent, async () => {
        // This save callback handles the complex async stage-change + inspection flow
        const name = document.getElementById('edit-containment-name')?.value.trim();
        if (!name) {
            showEditContainmentStatus('Please enter a containment name.', true);
            return false; // Keep modal open
        }
        
        const buildingId = document.getElementById('edit-containment-building')?.value;
        const building = currentProject.buildings?.find(b => b.id === buildingId);
        
        if (!building) {
            showEditContainmentStatus('Please select a building.', true);
            return false;
        }
        setLastBuildingId(currentProject.id, buildingId);

        const pickerResult = readContainmentSpacesFromPicker(
            '#edit-containment-spaces-list',
            building,
            containmentId
        );
        if (!pickerResult.ok) {
            showEditContainmentStatus(pickerResult.error, true);
            return false;
        }
        const { selectedSpaces, aggregatedMaterials } = pickerResult;
        
        const newStage = document.getElementById('edit-containment-stage')?.value;
        const previousStage = currentStage; // normalized at modal open time
        const editRegulatedArea = document.getElementById('edit-containment-regulated-area')?.checked ?? !!containment.regulatedArea;
        
        // --- Stage change detection & visual inspection logic ---
        let requiresInspection = false;
        let inspectionType = null;
        
        if (previousStage && previousStage !== newStage) {
            // Pre-Start Visual Inspection: Containment Preparation -> Active Abatement
            if (previousStage === STAGE_CONTAINMENT_PREPARATION && newStage === STAGE_ACTIVE_ABATEMENT) {
                requiresInspection = true;
                inspectionType = 'Pre-Start';
            }
            // Final Visual Inspection: Active Abatement -> Containment Clearance
            else if (previousStage === STAGE_ACTIVE_ABATEMENT && newStage === STAGE_CONTAINMENT_CLEARANCE) {
                requiresInspection = true;
                inspectionType = 'Final';
            }
        }
        
        let visualInspectionData = null;
        
        if (requiresInspection) {
            // Close the edit containment modal before opening inspection modal
            const existingModal = document.querySelector('.modal.active');
            if (existingModal) existingModal.remove();
            
            // Open visual inspection modal (returns a promise)
            const inspectionResult = await openVisualInspectionModal(inspectionType, name);
            
            // If user cancelled, stop everything (modal is already closed)
            if (inspectionResult === null) {
                // Re-render to restore state
                renderProject();
                return; // Don't return false since modal is already removed
            }
            
            visualInspectionData = inspectionResult;
            
            // If inspection FAILED, revert stage and save the failed inspection
            if (!inspectionResult.passed) {
                // Save the failed inspection record
                if (!containment.visualInspections) containment.visualInspections = [];
                containment.visualInspections.push({
                    type: inspectionType,
                    passed: false,
                    comments: inspectionResult.comments || '',
                    inspectorName: inspectionResult.inspectorName || '',
                    date: inspectionResult.date || getTodayLocal(),
                    createdAt: Date.now()
                });
                
                // Update containment with other changes but revert stage
                containment.name = name;
                containment.buildingId = buildingId;
                containment.buildingName = building.name || '';
                containment.stage = previousStage; // REVERT stage
                containment.spaces = selectedSpaces;
                containment.materials = aggregatedMaterials;
                containment.updatedAt = Date.now();
                
                saveCurrentProject();
                showNotification(`${inspectionType} Visual Inspection failed. Stage reverted to ${previousStage}.`, true);
                renderProject();
                return; // Modal already removed
            }
        }
        
        // If we get here: no inspection needed OR inspection passed
        
        // Build stage history
        let stageHistory = containment.stageHistory ? [...containment.stageHistory] : [];
        
        if (previousStage && previousStage !== newStage) {
            // Get inspector name from visual inspection data, or fallback to inspector profile
            let stageInspectorName = visualInspectionData?.inspectorName || '';
            if (!stageInspectorName && typeof getInspectorProfile === 'function') {
                stageInspectorName = (getInspectorProfile().name || '');
            }
            stageHistory.push({
                stage: newStage,
                changedAt: Date.now(),
                previousStage: previousStage,
                inspectorName: stageInspectorName
            });
        }
        
        let visualInspections = containment.visualInspections ? [...containment.visualInspections] : [];

        // Save visual inspection if inspection was required and passed
        if (requiresInspection && visualInspectionData && visualInspectionData.passed) {
            visualInspections.push({
                type: inspectionType,
                passed: true,
                comments: visualInspectionData.comments || '',
                inspectorName: visualInspectionData.inspectorName || '',
                date: visualInspectionData.date || getTodayLocal(),
                createdAt: Date.now()
            });
        }
        
        // Determine regulatedArea status from edit form; Pre-Start inspection overrides on pass
        let regulatedArea = editRegulatedArea;
        if (inspectionType === 'Pre-Start' && visualInspectionData?.passed) {
            regulatedArea = visualInspectionData.regulatedArea || false;
        }
        
        // Update the containment
        containment.name = name;
        containment.buildingId = buildingId;
        containment.buildingName = building.name || '';
        containment.stage = newStage;
        containment.stageHistory = stageHistory;
        containment.spaces = selectedSpaces;
        containment.materials = aggregatedMaterials;
        containment.visualInspections = visualInspections;
        containment.regulatedArea = regulatedArea;
        containment.updatedAt = Date.now();
        
        const containmentHazards = getContainmentMaterialHazards({
            ...containment,
            materials: aggregatedMaterials,
            spaces: selectedSpaces
        });
        const createdAir = [];
        const createdWipes = [];

        // Create clearance samples if transitioning to Containment Clearance (Final inspection passed)
        if (inspectionType === 'Final' &&
            newStage === STAGE_CONTAINMENT_CLEARANCE &&
            visualInspectionData?.passed) {
            if (containmentHazards.hasAsbestos && !regulatedArea) {
                createClearanceAirSamples(containment, visualInspectionData);
                createdAir.push('5 clearance air samples');
            }
            if (containmentHazards.hasLead) {
                createClearanceWipeSample(containment, visualInspectionData);
                createdWipes.push('1 clearance wipe sample');
            }
        }
        
        saveCurrentProject();
        
        if (requiresInspection) {
            // Modal was already closed for inspection flow
            const parts = [...createdAir, ...createdWipes];
            const message = parts.length
                ? `Containment saved. ${parts.join(' and ')} created.`
                : 'Containment saved and stage updated.';
            showNotification(message, false);
            renderProject();
            return; // Modal already removed
        } else {
            // Normal save (no inspection needed) - modal still open
            renderProject();
            // Return true so createModal closes the modal
        }
    });
    
    const modalContentEl = modal.querySelector('.modal-content');
    if (hasInspections && modalContentEl) {
        modalContentEl.classList.add('containment-edit-modal-wide');
        modalContentEl.style.maxWidth = 'min(920px, calc(100vw - 32px))';
    }
    
    // Helper to show status messages inside the modal
    function showEditContainmentStatus(message, isError) {
        const statusEl = document.getElementById('edit-containment-status-msg');
        if (!statusEl) return;
        statusEl.textContent = message;
        statusEl.className = `text-sm font-medium p-2 rounded ${isError ? 'bg-red-50 text-red-700' : 'bg-green-50 text-green-700'}`;
        statusEl.classList.remove('hidden');
    }
    
    // Function to render spaces for a building
    const renderSpacesForBuilding = (buildingId, preselectedNames, preselectedMatsMap) => {
        const spacesSection = document.getElementById('edit-containment-spaces-section');
        const spacesList = document.getElementById('edit-containment-spaces-list');
        
        if (!buildingId) {
            spacesSection.classList.add('hidden');
            return;
        }
        
        const building = currentProject.buildings?.find(b => b.id === buildingId);
        if (!building || !building.spaces || building.spaces.length === 0) {
            spacesList.innerHTML = '<p class="text-sm text-gray-500">No spaces available for this building.</p>';
            spacesSection.classList.remove('hidden');
            return;
        }
        
        // Check which spaces are already in other containments
        const spacesInOtherContainments = new Map();
        (currentProject.containments || []).forEach(c => {
            if (c.id === containmentId) return; // Skip current containment
            if (c.buildingId === buildingId) {
                (c.spaces || []).forEach(space => {
                    const spaceName = space.spaceName || space.name;
                    if (spaceName) {
                        if (!spacesInOtherContainments.has(spaceName)) {
                            spacesInOtherContainments.set(spaceName, []);
                        }
                        spacesInOtherContainments.get(spaceName).push(c.name || 'Unnamed');
                    }
                });
            }
        });
        
        const materialAllocations = getContainmentMaterialAllocations(buildingId, containmentId);

        spacesList.innerHTML = building.spaces.map(space => {
            const isInOther = spacesInOtherContainments.has(space.name);
            const otherContainments = isInOther ? spacesInOtherContainments.get(space.name) : [];
            const isPreselected = preselectedNames.has(space.name) || preselectedNames.has(space.id);
            const preselMatMap = preselectedMatsMap?.get(space.name) || preselectedMatsMap?.get(space.id);
            return buildContainmentSpacePickerCard(space, {
                isInOther,
                otherContainments,
                isSpaceChecked: isPreselected,
                preselMatMap: isPreselected ? preselMatMap : null,
                materialAllocations,
                defaultAllMaterialsChecked: false
            });
        }).join('');

        wireContainmentSpacePickerList(spacesList, materialAllocations);
        
        spacesSection.classList.remove('hidden');
    };
    
    // Add event listener for building selection and containment name suffix
    setTimeout(() => {
        wireContainmentNameSuffix('edit-containment-name', 'edit-containment-suffix');
        const buildingSelect = document.getElementById('edit-containment-building');
        if (buildingSelect) {
            if (containment.buildingId) {
                renderSpacesForBuilding(containment.buildingId, preselectedSpaceNames, preselectedMaterialsBySpace);
            }

            buildingSelect.addEventListener('change', function() {
                if (this.value) setLastBuildingId(currentProject.id, this.value);
                renderSpacesForBuilding(this.value, preselectedSpaceNames, preselectedMaterialsBySpace);
            });
            // Only auto-select for containments without a building — overriding
            // an existing assignment with the "last used" building silently
            // mismatched the select and the rendered spaces.
            if (!containment.buildingId) {
                applyLastBuildingSelection(buildingSelect);
            }
        }
        wireContainmentVisualInspectionActions(containmentId);
    }, 100);
}

function deleteContainment(containmentId) {
    if (!confirm('Delete this containment? This cannot be undone.')) return;
    currentProject.containments = currentProject.containments.filter(c => c.id !== containmentId);
    saveCurrentProject();
    renderProject();
}

function openAddAirSampleModal() {
    const containmentOptions = (currentProject.containments || []).map(c => 
        `<option value="${c.id}">${escapeHtml(getContainmentDisplayName(c.name))}</option>`
    ).join('');
    
    const modal = createModal('Add Air Sample', `
        <div class="space-y-4">
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Date Sampled</label>
                <input type="date" id="new-sample-date" class="w-full p-3 border rounded-lg" value="${getTodayLocal()}">
            </div>
            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample ID</label>
                    <div id="new-sample-id-container"></div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Sample Type</label>
                    <select id="new-sample-type" class="w-full p-3 border rounded-lg bg-white">
                        <option value="Ambient" selected>Ambient</option>
                        <option value="Personal">Personal</option>
                        <option value="Clearance">Clearance</option>
                    </select>
                </div>
            </div>
            ${buildAirSampleHazardSelectorHtml('new-sample', currentProject)}
            
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Location / Comments</label>
                <input type="text" id="new-sample-location" class="w-full p-3 border rounded-lg" placeholder="e.g., Outside Containment 1, North Wall">
            </div>
            
            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Containment (optional)</label>
                <select id="new-sample-containment" class="w-full p-3 border rounded-lg bg-white">
                    <option value="">-- None --</option>
                    ${containmentOptions}
                </select>
            </div>
            
            <div class="border-t pt-4 mt-4">
                <h4 class="font-medium text-gray-800 mb-3">Sampling Times & Flow Rates</h4>
                <div class="grid grid-cols-2 gap-4">
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Start Time</label>
                        <input type="time" id="new-sample-start-time" class="w-full p-3 border rounded-lg" onchange="updateSampleCalc('new')">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Start Flow Rate (L/min)</label>
                        <input type="number" id="new-sample-start-flow" class="w-full p-3 border rounded-lg" placeholder="2.0" step="0.1" value="2.0" onchange="updateSampleCalc('new')">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Stop Time</label>
                        <input type="time" id="new-sample-stop-time" class="w-full p-3 border rounded-lg" onchange="updateSampleCalc('new')">
                    </div>
                    <div>
                        <label class="block text-sm font-medium text-gray-700 mb-1">Stop Flow Rate (L/min)</label>
                        <input type="number" id="new-sample-stop-flow" class="w-full p-3 border rounded-lg" placeholder="2.0" step="0.1" onchange="updateSampleCalc('new')">
                    </div>
                </div>
                
                <!-- Live Calculation Preview -->
                <div id="new-sample-calc-preview" class="mt-4 p-3 bg-indigo-50 rounded-lg hidden">
                    <div class="grid grid-cols-2 gap-4 text-sm">
                        <div>
                            <span class="text-indigo-600 font-medium">Time Elapsed:</span>
                            <span id="new-sample-time-elapsed" class="text-indigo-800 font-bold ml-1">--</span>
                        </div>
                        <div>
                            <span class="text-indigo-600 font-medium">Sampling Volume:</span>
                            <span id="new-sample-volume" class="text-indigo-800 font-bold ml-1">--</span>
                        </div>
                        <div>
                            <span class="text-indigo-600 font-medium">Avg Flow Rate:</span>
                            <span id="new-sample-avg-flow" class="text-indigo-800 font-bold ml-1">--</span>
                        </div>
                    </div>
                </div>
            </div>
        </div>
    `, () => {
        const sampleType = document.getElementById('new-sample-type').value;
        const hazardType = normalizeHazardType(document.getElementById('new-sample-hazard')?.value);
        if (!hazardType || !document.getElementById('new-sample-hazard')?.value) {
            alert('Please select a hazard type (Asb or Pb).');
            return false;
        }
        const sampleId = resolveAirSampleIdFromForm(sampleType, hazardType, document.getElementById('new-sample-id-suffix')?.value.trim());
        if (!sampleId) {
            alert('Please enter a sample ID');
            return false;
        }
        
        if (!currentProject.airSamples) currentProject.airSamples = [];
        const containmentIdVal = document.getElementById('new-sample-containment').value;
        const containment = containmentIdVal ? currentProject.containments?.find(c => c.id === containmentIdVal) : null;
        const startTime = document.getElementById('new-sample-start-time').value;
        const stopTime = document.getElementById('new-sample-stop-time').value;
        const startFlowRate = parseFloat(document.getElementById('new-sample-start-flow').value) || null;
        const stopFlowRate = parseFloat(document.getElementById('new-sample-stop-flow').value) || null;
        const timeElapsed = calculateTimeElapsed(startTime, stopTime);
        const samplingVolume = calculateSamplingVolume(startFlowRate, stopFlowRate, timeElapsed);
        currentProject.airSamples.push({
            id: generateId(),
            sampleId,
            type: sampleType,
            hazardType,
            location: document.getElementById('new-sample-location').value.trim(),
            containmentId: containmentIdVal,
            containmentName: containment?.name || '',
            date: document.getElementById('new-sample-date').value,
            startTime,
            stopTime,
            startFlowRate,
            stopFlowRate,
            timeElapsed: timeElapsed || null,
            sampleVolume: samplingVolume ? Number(samplingVolume.toFixed(2)) : null,
            samplingVolume: samplingVolume ? Number(samplingVolume.toFixed(2)) : null
        });
        saveCurrentProject();
        renderProject();
    });

    wireAirSampleIdTypeChange(modal, 'new-sample-type', 'new-sample-hazard', 'new-sample-id-container', 'new-sample-id', 'new-sample-id-suffix');
}

function openEditAirSampleModal(sampleId) {
    const sample = currentProject.airSamples?.find(s => s.id === sampleId);
    if (!sample) return;
    
    const containmentOptions = (currentProject.containments || []).map(c => 
        `<option value="${c.id}" ${c.id === sample.containmentId ? 'selected' : ''}>${escapeHtml(getContainmentDisplayName(c.name))}</option>`
    ).join('');

    const hasSetAlready = !!sample.sampleSetId;
    const otherSamples = (currentProject.airSamples || []).filter(s => {
        if (s.id === sampleId) return false;
        if (!s.sampleSetId) return true;
        if (hasSetAlready && s.sampleSetId === sample.sampleSetId) return true;
        return false;
    });
    const sampleSetPickerRows = otherSamples.sort((a, b) => (a.sampleId || '').localeCompare(b.sampleId || '')).map(s => {
        const inSet = hasSetAlready && s.sampleSetId === sample.sampleSetId;
        const cbId = `sample-set-cb-${s.id}`;
        return `<div class="sample-set-row modal-selection-option" data-sample-id="${s.id}">
            ${buildModalCheckboxRow(
                cbId,
                'sample-set-cb',
                `value="${escapeHtml(s.id)}" ${inSet ? 'checked' : ''}`,
                `<span class="modal-check-title">${escapeHtml(s.sampleId || s.id)}</span><span class="modal-check-subtitle">${escapeHtml(s.type || 'Ambient')}</span>`
            )}
            <input type="text" class="sample-set-location border rounded ${inSet ? '' : 'hidden'}" data-sample-id="${s.id}" value="${escapeHtml(s.location || '')}" placeholder="Location / Comments" style="padding:0.3rem 0.5rem; font-size:0.875rem;">
        </div>`;
    }).join('');
    
    const hasSampleSetPanel = otherSamples.length > 0;
    // Form column constraints apply only while the set panel is visible (toggled on).
    // When the panel is hidden, the form fills the modal width.
    const formColExpandedCss = 'flex: 0 0 390px; max-width: none;';
    const formColStyle = (hasSampleSetPanel && hasSetAlready)
        ? `${formColExpandedCss} min-width: 0; display: flex; flex-direction: column; gap: 0.35rem;`
        : 'flex: 1; min-width: 0; display: flex; flex-direction: column; gap: 0.35rem;';

    const sampleHazard = getAirSampleHazardType(sample);
    const resolvedType = ['Personal', 'Clearance'].includes(sample.type) ? sample.type : 'Ambient';

    const modal = createModal('Edit Air Sample', `
        <div id="edit-air-sample-layout" style="display: flex; gap: 1rem; align-items: flex-start; min-width:0;">
            <div id="edit-air-sample-form-col" style="${formColStyle}">
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 0.75rem;">
                    <div>
                        <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Sample ID</label>
                        <div id="edit-sample-id-container"></div>
                    </div>
                    <div>
                        <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Sample Type</label>
                        <select id="edit-sample-type" class="w-full border rounded bg-white" style="padding:0.3rem 0.5rem; font-size:0.875rem;">
                            <option value="Ambient" ${resolvedType === 'Ambient' ? 'selected' : ''}>Ambient</option>
                            <option value="Personal" ${resolvedType === 'Personal' ? 'selected' : ''}>Personal</option>
                            <option value="Clearance" ${resolvedType === 'Clearance' ? 'selected' : ''}>Clearance</option>
                        </select>
                    </div>
                </div>

                ${buildAirSampleHazardSelectorHtml('edit-sample', currentProject, sampleHazard)}
                
                <div>
                    <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Location / Comments</label>
                    <input type="text" id="edit-sample-location" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${escapeHtml(sample.location || '')}">
                </div>
                
                <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 0.75rem;">
                    <div>
                        <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Containment (optional)</label>
                        <select id="edit-sample-containment" class="w-full border rounded bg-white" style="padding:0.3rem 0.5rem; font-size:0.875rem;">
                            <option value="">-- None --</option>
                            ${containmentOptions}
                        </select>
                    </div>
                    <div>
                        <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Date Sampled</label>
                        <input type="date" id="edit-sample-date" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${sample.date || ''}">
                    </div>
                </div>
                
                <div style="border-top: 1px solid #e5e7eb; padding-top: 0.35rem; margin-top: 0.15rem;">
                    <h4 style="font-size:0.85rem; font-weight:600; color:#1f2937; margin-bottom:0.25rem;">Sampling Times & Flow Rates</h4>
                    <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 0.35rem 0.75rem;">
                        <div>
                            <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Start Time</label>
                            <input type="time" id="edit-sample-start-time" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${sample.startTime || ''}" onchange="updateSampleCalc('edit')">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Start Flow Rate (L/min)</label>
                            <input type="number" id="edit-sample-start-flow" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${sample.startFlowRate || ''}" step="0.1" onchange="updateSampleCalc('edit')">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Stop Time</label>
                            <input type="time" id="edit-sample-stop-time" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${sample.stopTime || ''}" onchange="updateSampleCalc('edit')">
                        </div>
                        <div>
                            <label class="block text-xs font-medium text-gray-700" style="margin-bottom:2px;">Stop Flow Rate (L/min)</label>
                            <input type="number" id="edit-sample-stop-flow" class="w-full border rounded" style="padding:0.3rem 0.5rem; font-size:0.875rem;" value="${sample.stopFlowRate || ''}" step="0.1" onchange="updateSampleCalc('edit')">
                        </div>
                    </div>
                    
                    <div id="edit-sample-calc-preview" class="bg-indigo-50 rounded ${sample.startTime && sample.stopTime ? '' : 'hidden'}" style="margin-top:0.3rem; padding:0.3rem 0.5rem;">
                        <div style="display: grid; grid-template-columns: 1fr 1fr 1fr; gap: 0.25rem; font-size:0.8rem;">
                            <div>
                                <span class="text-indigo-600 font-medium">Elapsed:</span>
                                <span id="edit-sample-time-elapsed" class="text-indigo-800 font-bold ml-1">--</span>
                            </div>
                            <div>
                                <span class="text-indigo-600 font-medium">Volume:</span>
                                <span id="edit-sample-volume" class="text-indigo-800 font-bold ml-1">--</span>
                            </div>
                            <div>
                                <span class="text-indigo-600 font-medium">Avg Flow:</span>
                                <span id="edit-sample-avg-flow" class="text-indigo-800 font-bold ml-1">--</span>
                            </div>
                        </div>
                    </div>
                </div>

                ${otherSamples.length > 0 ? `
                <div style="border-top: 1px solid #e5e7eb; padding-top: 0.3rem; margin-top: 0.15rem;">
                    ${buildModalCheckboxRow(
                        'edit-sample-set-toggle',
                        '',
                        hasSetAlready ? 'checked' : '',
                        '<span class="modal-check-title" style="font-size:0.8rem;">Apply to Sample Set</span><span class="modal-check-subtitle" style="font-size:0.7rem;">Sync date, times, and flow rates to selected samples.</span>'
                    )}
                </div>
                ` : ''}
            </div>

            ${otherSamples.length > 0 ? `
            <div id="edit-sample-set-panel" class="${hasSetAlready ? '' : 'hidden is-collapsed'}" style="flex: 1 1 440px; min-width: 380px; border-left: 1px solid #e5e7eb; padding-left: 1rem;">
                <h4 style="font-size:0.85rem; font-weight:600; color:#1f2937; margin-bottom:0.35rem;">Sample Set</h4>
                <div id="edit-sample-set-picker" class="modal-selection-box max-h-80 overflow-y-auto">
                    ${sampleSetPickerRows}
                </div>
            </div>
            ` : ''}
        </div>
    `, () => {
        const editSampleType = document.getElementById('edit-sample-type').value;
        const editHazardType = normalizeHazardType(document.getElementById('edit-sample-hazard')?.value);
        if (!document.getElementById('edit-sample-hazard')?.value) {
            alert('Please select a hazard type (Asb or Pb).');
            return false;
        }
        const sampleIdVal = resolveAirSampleIdFromForm(editSampleType, editHazardType, document.getElementById('edit-sample-id-suffix')?.value.trim());
        if (!sampleIdVal) {
            alert('Please enter a sample ID');
            return false;
        }
        
        sample.sampleId = sampleIdVal;
        sample.type = editSampleType;
        sample.hazardType = editHazardType;
        sample.location = document.getElementById('edit-sample-location').value.trim();
        const containmentIdVal = document.getElementById('edit-sample-containment').value;
        sample.containmentId = containmentIdVal;
        const containment = containmentIdVal ? currentProject.containments?.find(c => c.id === containmentIdVal) : null;
        sample.containmentName = containment?.name || '';
        sample.date = document.getElementById('edit-sample-date').value;
        sample.startTime = document.getElementById('edit-sample-start-time').value;
        sample.stopTime = document.getElementById('edit-sample-stop-time').value;
        sample.startFlowRate = parseFloat(document.getElementById('edit-sample-start-flow').value) || null;
        sample.stopFlowRate = parseFloat(document.getElementById('edit-sample-stop-flow').value) || null;
        const editTimeElapsed = calculateTimeElapsed(sample.startTime, sample.stopTime);
        const editSamplingVolume = calculateSamplingVolume(sample.startFlowRate, sample.stopFlowRate, editTimeElapsed);
        sample.timeElapsed = editTimeElapsed || null;
        sample.sampleVolume = editSamplingVolume ? Number(editSamplingVolume.toFixed(2)) : null;
        sample.samplingVolume = editSamplingVolume ? Number(editSamplingVolume.toFixed(2)) : null;

        const setToggle = document.getElementById('edit-sample-set-toggle');
        if (setToggle && setToggle.checked) {
            const checkedIds = Array.from(document.querySelectorAll('.sample-set-cb:checked')).map(cb => cb.value);
            if (checkedIds.length > 0) {
                const setId = sample.sampleSetId || ('set_' + generateId());
                sample.sampleSetId = setId;
                const syncFields = {
                    date: sample.date,
                    startTime: sample.startTime,
                    stopTime: sample.stopTime,
                    startFlowRate: sample.startFlowRate,
                    stopFlowRate: sample.stopFlowRate,
                    timeElapsed: sample.timeElapsed,
                    sampleVolume: sample.sampleVolume,
                    samplingVolume: sample.samplingVolume
                };
                checkedIds.forEach(id => {
                    const linked = currentProject.airSamples.find(s => s.id === id);
                    if (linked) {
                        linked.sampleSetId = setId;
                        Object.assign(linked, syncFields);
                        const locInput = document.querySelector(`.sample-set-location[data-sample-id="${id}"]`);
                        if (locInput) linked.location = locInput.value.trim();
                    }
                });
                (currentProject.airSamples || []).forEach(s => {
                    if (s.sampleSetId === setId && s.id !== sample.id && !checkedIds.includes(s.id)) {
                        delete s.sampleSetId;
                    }
                });
            } else {
                delete sample.sampleSetId;
            }
        } else if (setToggle) {
            const oldSetId = sample.sampleSetId;
            delete sample.sampleSetId;
            if (oldSetId) {
                const remaining = (currentProject.airSamples || []).filter(s => s.sampleSetId === oldSetId);
                if (remaining.length < 2) {
                    remaining.forEach(s => { delete s.sampleSetId; });
                }
            }
        }
        
        saveCurrentProject();
        renderProject();
    });

    modal.querySelector('.modal-content')?.classList.add('air-sample-edit-modal');
    wireAirSampleIdTypeChange(modal, 'edit-sample-type', 'edit-sample-hazard', 'edit-sample-id-container', 'edit-sample-id', 'edit-sample-id-suffix', { currentSampleId: sample.sampleId || '', compact: true, autoSuggestOnTypeChange: false });

    const editFooter = modal.querySelector('.modal-footer');
    if (editFooter) {
        editFooter.classList.remove('justify-end');
        editFooter.classList.add('justify-between');
        const deleteBtn = document.createElement('button');
        deleteBtn.type = 'button';
        deleteBtn.className = 'btn btn-danger';
        deleteBtn.textContent = 'Delete Sample';
        deleteBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            if (!confirm('Delete this air sample? This cannot be undone.')) return;
            dismissModal(modal);
            deleteAirSample(sampleId, true);
        });
        editFooter.insertBefore(deleteBtn, editFooter.firstChild);
    }

    setTimeout(() => {
        updateSampleCalc('edit');

        const modalContentEl = modal.querySelector('.modal-content');
        if (modalContentEl) {
            modalContentEl.style.padding = '0';
            const titleEl = modalContentEl.querySelector('h3');
            if (titleEl) { titleEl.style.marginBottom = '0'; titleEl.style.fontSize = '1.05rem'; }
            const footerEl = modalContentEl.querySelector('.modal-footer');
            if (footerEl) { footerEl.style.marginTop = '0'; footerEl.style.paddingTop = '0'; }
            modalContentEl.querySelectorAll('input, select').forEach(el => {
                el.style.paddingLeft = '0.5rem';
                el.style.paddingRight = '0.5rem';
            });
        }

        // Show/hide per-row Location/Comments input alongside each sample-set checkbox.
        // Width = 70% of main Location input, then +20% (i.e. 84%). Inputs sit right next to
        // each sample's name/type pair (no auto-right alignment) so they hug the label.
        const sizeSetLocationInputs = () => {
            document.querySelectorAll('.sample-set-location').forEach(inp => {
                inp.style.width = 'auto';
                inp.style.flex = '1 1 auto';
                inp.style.marginLeft = '0';
            });
        };
        sizeSetLocationInputs();
        document.querySelectorAll('.sample-set-cb').forEach(cb => {
            cb.addEventListener('change', () => {
                const row = cb.closest('.sample-set-row');
                const loc = row?.querySelector('.sample-set-location');
                if (loc) {
                    loc.classList.toggle('hidden', !cb.checked);
                    if (cb.checked) {
                        sizeSetLocationInputs();
                        loc.focus();
                    }
                }
            });
        });

        const toggle = document.getElementById('edit-sample-set-toggle');
        const panel = document.getElementById('edit-sample-set-panel');
        const formCol = document.getElementById('edit-air-sample-form-col');
        if (toggle && panel) {
            const mcEl = modalContentEl || panel.closest('.modal-content');
            const applyFormColLayout = (expanded) => {
                if (!formCol) return;
                if (expanded) {
                    formCol.style.flex = '0 0 390px';
                    formCol.style.maxWidth = 'none';
                } else {
                    formCol.style.flex = '1';
                    formCol.style.maxWidth = 'none';
                }
            };
            const applyWidth = (expanded) => {
                if (mcEl) {
                    mcEl.style.width = expanded ? 'calc(100vw - 48px)' : '100%';
                    mcEl.style.maxWidth = expanded ? '940px' : '600px';
                    mcEl.style.transition = 'max-width 0.2s ease';
                }
                applyFormColLayout(expanded);
                requestAnimationFrame(sizeSetLocationInputs);
            };
            if (panel) panel.classList.toggle('is-collapsed', !hasSetAlready);
            applyWidth(hasSetAlready);
            toggle.addEventListener('change', () => {
                const show = toggle.checked;
                panel.classList.toggle('hidden', !show);
                panel.classList.toggle('is-collapsed', !show);
                applyWidth(show);
            });
        }
    }, 100);
}

function deleteAirSample(sampleId, skipConfirm = false) {
    if (!skipConfirm && !confirm('Delete this air sample? This cannot be undone.')) return;
    currentProject.airSamples = currentProject.airSamples.filter(s => s.id !== sampleId);
    saveCurrentProject();
    renderProject();
}

// ============================================
// OVERVIEW CARD
// ============================================

function getStageClass(stage) {
    const stageClasses = {
        'Containment Preparation': 'stage-preparation',
        'Active Abatement': 'stage-active',
        'Containment Clearance': 'stage-clearance',
        'Containment Teardown': 'stage-teardown',
        'Abatement Completed': 'stage-completed'
    };
    if (stageClasses[stage]) return stageClasses[stage];
    // Fallback for old abbreviated names
    const s = (stage || 'Preparation').toLowerCase();
    if (s.includes('preparation')) return 'stage-preparation';
    if (s.includes('active')) return 'stage-active';
    if (s.includes('clearance')) return 'stage-clearance';
    if (s.includes('teardown')) return 'stage-teardown';
    if (s.includes('completed')) return 'stage-completed';
    return 'stage-preparation';
}

// Normalize old abbreviated stage names to full names
function normalizeStage(stage) {
    const map = {
        'Preparation': STAGE_CONTAINMENT_PREPARATION,
        'Active': STAGE_ACTIVE_ABATEMENT,
        'Clearance': STAGE_CONTAINMENT_CLEARANCE,
        'Teardown': STAGE_CONTAINMENT_TEARDOWN,
        'Completed': STAGE_ABATEMENT_COMPLETED
    };
    return map[stage] || stage || STAGE_CONTAINMENT_PREPARATION;
}

/** The containment's stage as of the end of the given local day (YYYY-MM-DD),
 *  reconstructed from stageHistory. Returns null when the containment did not
 *  exist yet on that day; falls back to the current stage for legacy data
 *  without usable history. */
function containmentStageOnDate(containment, dateStr) {
    const dayEnd = new Date(`${dateStr}T23:59:59.999`).getTime();
    const history = (Array.isArray(containment?.stageHistory) ? containment.stageHistory : [])
        .filter(h => h && typeof h.changedAt === 'number')
        .sort((a, b) => a.changedAt - b.changedAt);
    if (Number.isNaN(dayEnd) || history.length === 0) return normalizeStage(containment?.stage);
    let stage = null;
    for (const h of history) {
        if (h.changedAt <= dayEnd) stage = h.stage;
        else break;
    }
    if (stage) return normalizeStage(stage);
    // Every recorded change happened after that day. If the earliest entry is
    // the creation record (no previousStage), the containment didn't exist yet.
    const first = history[0];
    if (first.previousStage) return normalizeStage(first.previousStage);
    return null;
}

/** Work-location containments for a daily log: the snapshot stored on the log
 *  merged with containments whose stage on the log's date was active. The
 *  snapshot alone goes stale when the stage is changed after the log is
 *  created (e.g. log entered in the morning, abatement marked active later
 *  that day), which made generated logs say "No active containments". */
function getActiveContainmentNamesForLog(project, log) {
    const snapshot = Array.isArray(log?.activeContainments) ? log.activeContainments : [];
    const computed = (project?.containments || [])
        .filter(c => {
            const stage = containmentStageOnDate(c, log?.date);
            return stage && ACTIVE_CONTAINMENT_STAGES.includes(stage);
        })
        .map(c => c.name || 'Unnamed');
    return [...new Set([...snapshot, ...computed])];
}

function renderOverviewCard() {
    _shellRefresh();
    const overviewText = document.getElementById('oversight-project-overview');
    if (overviewText) {
        const siteName = currentProject.siteName || currentProject.name || '';
        const addr = currentProject.siteAddress || '';
        overviewText.textContent = siteName ? `${siteName}${addr ? ' — ' + addr : ''}` : (addr || 'No site details');
    }
    
    // Active Containments column
    const containmentsCol = document.getElementById('overview-containments-col');
    const containmentsList = document.getElementById('overview-containments-list');
    if (containmentsCol && containmentsList) {
        const activeContainments = (currentProject.containments || []).filter(c => {
            const stage = normalizeStage(c.stage);
            return ACTIVE_CONTAINMENT_STAGES.includes(stage);
        });
        
        if (activeContainments.length > 0) {
            containmentsCol.classList.remove('hidden');
            containmentsList.innerHTML = activeContainments.map(c => `
                <div class="overview-item">
                    <div class="flex items-start justify-between gap-2">
                        <div class="flex-1 min-w-0">
                            <div class="overview-item-name">${escapeHtml(getContainmentDisplayName(c.name))}</div>
                            <div class="overview-item-detail">${escapeHtml(c.buildingName || '')}</div>
                            <span class="overview-item-stage ${getStageClass(normalizeStage(c.stage))}">${normalizeStage(c.stage)}</span>
                        </div>
                        <button class="btn btn-secondary btn-sm text-xs flex-shrink-0" style="padding: 0.25rem 0.5rem; min-height: auto; font-size: 0.6875rem;" onclick="openEditContainmentModal('${c.id}')">Edit Stage</button>
                    </div>
                </div>
            `).join('');
        } else {
            containmentsCol.classList.add('hidden');
        }
    }
    
    // Active Sample Collection column
    const airCol = document.getElementById('overview-airmonitoring-col');
    const airList = document.getElementById('overview-airmonitoring-list');
    if (airCol && airList) {
        const collectingSamples = (currentProject.airSamples || []).filter(s => s.startTime && !s.stopTime);
        
        if (collectingSamples.length > 0) {
            airCol.classList.remove('hidden');
            airList.innerHTML = collectingSamples.map(s => `
                <div class="overview-item">
                    <div class="flex items-start justify-between gap-2">
                        <div class="flex-1 min-w-0">
                            <div class="overview-item-name">${escapeHtml(s.sampleId || s.id)}</div>
                            <div class="overview-item-detail">${escapeHtml(s.type || 'Ambient')} · Started ${s.startTime || '--:--'}</div>
                        </div>
                        <button class="btn btn-secondary btn-sm text-xs flex-shrink-0" style="padding: 0.25rem 0.5rem; min-height: auto; font-size: 0.6875rem;" onclick="openEditAirSampleModal('${s.id}')">Edit Sample</button>
                    </div>
                </div>
            `).join('');
        } else {
            airCol.classList.add('hidden');
        }
    }
    
    // Update column layout
    const columnsEl = document.getElementById('overview-columns');
    if (columnsEl) {
        const visibleCols = columnsEl.querySelectorAll('.overview-column:not(.hidden)');
        if (visibleCols.length === 1) {
            columnsEl.classList.add('single-column');
        } else {
            columnsEl.classList.remove('single-column');
        }
    }
}

// ============================================
// SUBVIEW NAVIGATION
// ============================================

function navigateToSubview(view) {
    // The redesigned shell uses tabs instead of subviews. Map the legacy
    // names so existing call sites continue to work.
    currentSubview = view;
    const tabMap = { workerRoster: 'team', dailyLog: 'logs' };
    const tab = view ? (tabMap[view] || 'overview') : 'overview';
    if (window.OverShell && typeof window.OverShell.switchTab === 'function') {
        window.OverShell.switchTab(tab);
    }
}

// ============================================
// WORKER ROSTER
// ============================================

function isDateExpired(dateStr) {
    if (!dateStr) return false;
    // Compare dates in local timezone
    const date = new Date(dateStr + 'T23:59:59');
    return date < new Date();
}

function formatDateText(dateStr) {
    if (!dateStr) return 'N/A';
    const date = new Date(dateStr + 'T00:00:00');
    if (isNaN(date.getTime())) return dateStr;
    return date.toLocaleDateString('en-US', { month: '2-digit', day: '2-digit', year: 'numeric' });
}

/** Ensure roster rows match Worker Roster Template.docx fields (legacy imports). */
function normalizeWorkerRoster(workers) {
    return (workers || []).map(w => {
        const copy = { ...w };
        if (!copy.certificationType) {
            copy.certificationType = (copy.role && /supervisor/i.test(copy.role)) ? 'S' : 'W';
        }
        if (!copy.aheraExpiration && copy.certificationExpiration) {
            copy.aheraExpiration = copy.certificationExpiration;
        }
        if (!Array.isArray(copy.respiratorTypes)) {
            copy.respiratorTypes = copy.respiratorTypes ? [].concat(copy.respiratorTypes) : [];
        }
        return copy;
    });
}

function renderWorkerRosterView(project) {
    _shellRefresh();
    const workerRosterView = document.getElementById('worker-roster-view');
    if (!workerRosterView) return;

    const workers = project.workerRoster || [];
    const workerCards = workers.length
        ? workers.map(worker => {
            const expiredLabels = [];
            if (isDateExpired(worker.aheraExpiration)) expiredLabels.push('AHERA');
            if (isDateExpired(worker.medicalExpiration)) expiredLabels.push('Medical');
            if (isDateExpired(worker.respiratorFitExpiration)) expiredLabels.push('Respirator Fit');
            if (isDateExpired(worker.leadExpiration)) expiredLabels.push('Lead');
            if (isDateExpired(worker.leadMedExpiration)) expiredLabels.push('Lead Med');
            const respirators = (worker.respiratorTypes || []).join(', ') || 'N/A';
            const hasExpired = expiredLabels.length > 0;
            const certType = worker.certificationType === 'S' ? 'Supervisor' : 'Worker';
            const certBadgeClass = worker.certificationType === 'S'
                ? 'bg-purple-100 text-purple-700'
                : 'bg-blue-100 text-blue-700';
            return `
                <div class="list-item-card hover-reveal-card ${hasExpired ? 'border-red-200 bg-red-50/50' : ''}">
                    <div class="flex items-start justify-between gap-4">
                        <div class="flex-1 min-w-0">
                            <div class="flex items-center gap-2 mb-1">
                                <h4 class="font-semibold text-gray-900 ${hasExpired ? 'text-red-900' : ''}">${escapeHtml(worker.name)}</h4>
                                <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium ${certBadgeClass}">${certType}</span>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-3 gap-x-4 gap-y-1 text-sm text-gray-600 mt-2">
                                <div>
                                    <span class="text-gray-400">AHERA:</span>
                                    <span class="${isDateExpired(worker.aheraExpiration) ? 'text-red-600 font-medium' : ''}">${formatDateText(worker.aheraExpiration)}</span>
                                </div>
                                <div>
                                    <span class="text-gray-400">Medical:</span>
                                    <span class="${isDateExpired(worker.medicalExpiration) ? 'text-red-600 font-medium' : ''}">${formatDateText(worker.medicalExpiration)}</span>
                                </div>
                                <div>
                                    <span class="text-gray-400">Respirator Fit:</span>
                                    <span class="${isDateExpired(worker.respiratorFitExpiration) ? 'text-red-600 font-medium' : ''}">${formatDateText(worker.respiratorFitExpiration)}</span>
                                </div>
                                <div>
                                    <span class="text-gray-400">Lead:</span>
                                    <span class="${isDateExpired(worker.leadExpiration) ? 'text-red-600 font-medium' : ''}">${formatDateText(worker.leadExpiration)}</span>
                                </div>
                                <div>
                                    <span class="text-gray-400">Lead Med:</span>
                                    <span class="${isDateExpired(worker.leadMedExpiration) ? 'text-red-600 font-medium' : ''}">${formatDateText(worker.leadMedExpiration)}</span>
                                </div>
                            </div>
                            <p class="text-sm text-gray-500 mt-2">
                                <span class="text-gray-400">Respirator:</span> ${escapeHtml(respirators)}
                            </p>
                            ${hasExpired ? `<p class="text-xs text-red-600 mt-1.5">Expired: ${expiredLabels.join(', ')}</p>` : ''}
                        </div>
                        <div class="action-buttons flex gap-2 flex-shrink-0">
                            <button type="button" class="edit-worker-btn btn btn-secondary btn-sm" data-worker-id="${worker.id}">Edit</button>
                            <button type="button" class="delete-worker-btn btn btn-danger btn-sm" data-worker-id="${worker.id}">Delete</button>
                        </div>
                    </div>
                </div>
            `;
        }).join('')
        : '<div class="text-center py-8 text-gray-500"><p>No workers have been added to this project yet.</p><p class="text-sm mt-1">Use the form above to add your first worker.</p></div>';

    workerRosterView.innerHTML = `
        <div class="card rounded-2xl">
            <div class="section-header flex justify-between items-center" style="background: transparent;">
                <div>
                    <h2 class="text-2xl font-semibold text-gray-900">Worker Roster</h2>
                    <p class="text-sm text-gray-600 mt-1">Manage workers for ${escapeHtml(project.projectNumber || 'this project')}</p>
                </div>
                <button class="btn btn-secondary btn-sm" id="worker-roster-back-btn">← Back to Project</button>
            </div>
            <div class="section-content space-y-6">
                <div class="bg-gray-50 rounded-xl p-6">
                    <h3 class="font-semibold text-lg text-gray-900 mb-4">Add New Worker</h3>
                    <form id="worker-roster-form" class="space-y-5">
                        <div class="grid grid-cols-1 md:grid-cols-2 gap-4">
                            <div>
                                <label for="worker-name" class="block text-sm font-medium text-gray-700 mb-1.5">Full Name</label>
                                <input type="text" id="worker-name" placeholder="Enter worker's full name" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors" required>
                            </div>
                            <div>
                                <label for="worker-type" class="block text-sm font-medium text-gray-700 mb-1.5">Certification Type</label>
                                <select id="worker-type" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg bg-white focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors" required>
                                    <option value="W">Worker (W)</option>
                                    <option value="S">Supervisor (S)</option>
                                </select>
                            </div>
                        </div>

                        <div>
                            <label class="block text-sm font-medium text-gray-700 mb-2">Expiration Dates</label>
                            <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                                <div>
                                    <label for="worker-ahera-exp" class="block text-xs text-gray-500 mb-1">AHERA</label>
                                    <input type="date" id="worker-ahera-exp" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors">
                                </div>
                                <div>
                                    <label for="worker-medical-exp" class="block text-xs text-gray-500 mb-1">Medical</label>
                                    <input type="date" id="worker-medical-exp" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors">
                                </div>
                                <div>
                                    <label for="worker-respirator-exp" class="block text-xs text-gray-500 mb-1">Respirator Fit Test *</label>
                                    <input type="date" id="worker-respirator-exp" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors" required>
                                </div>
                                <div>
                                    <label for="worker-lead-exp" class="block text-xs text-gray-500 mb-1">Lead Training Expires</label>
                                    <input type="date" id="worker-lead-exp" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors">
                                </div>
                                <div>
                                    <label for="worker-lead-med-exp" class="block text-xs text-gray-500 mb-1">Lead Medical Expires</label>
                                    <input type="date" id="worker-lead-med-exp" class="w-full px-4 py-2.5 border border-gray-300 rounded-lg focus:ring-2 focus:ring-indigo-500 focus:border-indigo-500 transition-colors">
                                </div>
                            </div>
                        </div>

                        <div>
                            <label class="block text-sm font-medium text-gray-700 mb-2">Respirator Type</label>
                            <div class="flex flex-wrap gap-4">
                                ${respiratorOptions.map(option => `
                                    <label class="inline-flex items-center gap-2 text-sm text-gray-700 cursor-pointer hover:text-gray-900 transition-colors">
                                        <input type="checkbox" value="${option}" class="respirator-type-checkbox h-4 w-4 text-indigo-600 border-gray-300 rounded focus:ring-indigo-500 cursor-pointer">
                                        <span>${option}</span>
                                    </label>
                                `).join('')}
                            </div>
                        </div>

                        <div class="pt-2">
                            <button type="submit" class="btn btn-primary">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"/></svg>
                                + Save
                            </button>
                        </div>
                    </form>
                </div>

                <div>
                    <div class="flex items-center justify-between mb-4">
                        <h3 class="font-semibold text-gray-900">${workers.length > 0 ? `Workers (${workers.length})` : 'Workers'}</h3>
                    </div>
                    <div id="worker-roster-list" class="space-y-3">${workerCards}</div>
                </div>
            </div>
        </div>
    `;

    // Back button
    workerRosterView.querySelector('#worker-roster-back-btn')?.addEventListener('click', () => navigateToSubview(null));

    // Add worker form
    const rosterForm = workerRosterView.querySelector('#worker-roster-form');
    rosterForm?.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = rosterForm.querySelector('#worker-name').value.trim();
        const type = rosterForm.querySelector('#worker-type').value;
        const aheraExp = rosterForm.querySelector('#worker-ahera-exp').value;
        const medicalExp = rosterForm.querySelector('#worker-medical-exp').value;
        const respiratorExp = rosterForm.querySelector('#worker-respirator-exp').value;
        const leadExp = rosterForm.querySelector('#worker-lead-exp').value;
        const leadMedExp = rosterForm.querySelector('#worker-lead-med-exp').value;
        const respiratorSelections = Array.from(rosterForm.querySelectorAll('.respirator-type-checkbox:checked')).map(cb => cb.value);
        if (!name) {
            showNotification('Enter a worker name.', true);
            return;
        }
        if (!respiratorExp) {
            showNotification('Respirator Fit Test expiration date is required.', true);
            return;
        }
        if (!respiratorSelections.length) {
            showNotification('Select at least one respirator type.', true);
            return;
        }

        const newWorker = {
            id: generateId(),
            name,
            certificationType: type,
            aheraExpiration: aheraExp,
            medicalExpiration: medicalExp,
            respiratorFitExpiration: respiratorExp,
            leadExpiration: leadExp,
            leadMedExpiration: leadMedExp,
            respiratorTypes: respiratorSelections,
            createdAt: Date.now()
        };

        if (!currentProject.workerRoster) currentProject.workerRoster = [];
        currentProject.workerRoster.push(newWorker);
        saveCurrentProject();
        showNotification('Worker added.');
        renderWorkerRosterView(currentProject);
    });

    // Delete worker buttons
    workerRosterView.querySelectorAll('.delete-worker-btn').forEach(button => {
        button.addEventListener('click', () => {
            const workerId = button.dataset.workerId;
            if (!workerId) return;
            const worker = workers.find(w => w.id === workerId);
            if (!confirm(`Remove ${worker?.name || 'this worker'}?`)) return;
            currentProject.workerRoster = (currentProject.workerRoster || []).filter(w => w.id !== workerId);
            saveCurrentProject();
            showNotification('Worker removed.');
            renderWorkerRosterView(currentProject);
        });
    });

    // Edit worker buttons
    workerRosterView.querySelectorAll('.edit-worker-btn').forEach(button => {
        button.addEventListener('click', () => {
            const workerId = button.dataset.workerId;
            if (!workerId) return;
            const worker = workers.find(w => w.id === workerId);
            if (worker) openEditWorkerModal(worker);
        });
    });
}

function openEditWorkerModal(worker) {
    closeAllModals();
    const modal = document.createElement('div');
    modal.className = 'modal active';

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 600px;">
            <h3>Edit Worker</h3>
            <form id="edit-worker-form" class="space-y-4">
                <p class="text-sm text-gray-600" style="margin-top:0;">Update information for ${escapeHtml(worker.name)}</p>
                <div>
                    <label for="edit-worker-name" class="block text-sm font-medium text-gray-700 mb-1">Worker Name</label>
                    <input type="text" id="edit-worker-name" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${escapeHtml(worker.name)}" required>
                </div>
                <div>
                    <label for="edit-worker-type" class="block text-sm font-medium text-gray-700 mb-1">Certification Type</label>
                    <select id="edit-worker-type" class="w-full border border-gray-300 rounded-lg p-3 bg-white focus:ring-2 focus:ring-indigo-500" required>
                        <option value="W" ${worker.certificationType === 'W' ? 'selected' : ''}>Worker (W)</option>
                        <option value="S" ${worker.certificationType === 'S' ? 'selected' : ''}>Supervisor (S)</option>
                    </select>
                </div>
                <div class="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label for="edit-worker-ahera-exp" class="block text-sm font-medium text-gray-700 mb-1">AHERA Training</label>
                        <input type="date" id="edit-worker-ahera-exp" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${worker.aheraExpiration || ''}">
                    </div>
                    <div>
                        <label for="edit-worker-medical-exp" class="block text-sm font-medium text-gray-700 mb-1">Asbestos Medical</label>
                        <input type="date" id="edit-worker-medical-exp" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${worker.medicalExpiration || ''}">
                    </div>
                    <div>
                        <label for="edit-worker-respirator-exp" class="block text-sm font-medium text-gray-700 mb-1">Respirator Fit Test *</label>
                        <input type="date" id="edit-worker-respirator-exp" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${worker.respiratorFitExpiration || ''}" required>
                    </div>
                    <div>
                        <label for="edit-worker-lead-exp" class="block text-sm font-medium text-gray-700 mb-1">Lead Training</label>
                        <input type="date" id="edit-worker-lead-exp" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${worker.leadExpiration || ''}">
                    </div>
                    <div>
                        <label for="edit-worker-lead-med-exp" class="block text-sm font-medium text-gray-700 mb-1">Lead Medical</label>
                        <input type="date" id="edit-worker-lead-med-exp" class="w-full border border-gray-300 rounded-lg p-3 focus:ring-2 focus:ring-indigo-500" value="${worker.leadMedExpiration || ''}">
                    </div>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-2">Respirator Type</label>
                    <div class="modal-check-group">
                        ${respiratorOptions.map(option => {
                            const rid = `edit-resp-${option.replace(/[^a-zA-Z0-9]+/g, '-')}`;
                            return buildModalCheckboxRow(
                                rid,
                                'edit-respirator-type-checkbox',
                                `value="${escapeHtml(option)}" ${worker.respiratorTypes?.includes(option) ? 'checked' : ''}`,
                                escapeHtml(option)
                            );
                        }).join('')}
                    </div>
                </div>
            </form>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary modal-cancel-btn" id="edit-worker-cancel-btn">Cancel</button>
                <button type="submit" form="edit-worker-form" class="btn btn-primary modal-save-btn">Save Changes</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    
    // Track mouse down position to prevent closing when dragging from inside modal
    let mouseDownOnBackdrop = false;
    
    modal.addEventListener('mousedown', (e) => {
        mouseDownOnBackdrop = (e.target === modal);
    });
    
    modal.addEventListener('click', (event) => {
        if (event.target === modal && mouseDownOnBackdrop) {
            closeModal();
        }
        mouseDownOnBackdrop = false;
    });
    modal.querySelector('#edit-worker-cancel-btn')?.addEventListener('click', closeModal);

    modal.querySelector('#edit-worker-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const name = modal.querySelector('#edit-worker-name').value.trim();
        const type = modal.querySelector('#edit-worker-type').value;
        const aheraExp = modal.querySelector('#edit-worker-ahera-exp').value;
        const medicalExp = modal.querySelector('#edit-worker-medical-exp').value;
        const respiratorExp = modal.querySelector('#edit-worker-respirator-exp').value;
        const leadExp = modal.querySelector('#edit-worker-lead-exp').value;
        const leadMedExp = modal.querySelector('#edit-worker-lead-med-exp').value;
        const respiratorSelections = Array.from(modal.querySelectorAll('.edit-respirator-type-checkbox:checked')).map(cb => cb.value);

        if (!name) { showNotification('Enter a worker name.', true); return; }
        if (!respiratorExp) { showNotification('Respirator Fit Test expiration date is required.', true); return; }
        if (!respiratorSelections.length) { showNotification('Select at least one respirator type.', true); return; }

        const updatedWorker = {
            ...worker,
            name,
            certificationType: type,
            aheraExpiration: aheraExp,
            medicalExpiration: medicalExp,
            respiratorFitExpiration: respiratorExp,
            leadExpiration: leadExp,
            leadMedExpiration: leadMedExp,
            respiratorTypes: respiratorSelections,
            updatedAt: Date.now()
        };

        currentProject.workerRoster = (currentProject.workerRoster || []).map(w => w.id === worker.id ? updatedWorker : w);
        saveCurrentProject();
        showNotification('Worker updated.');
        closeModal();
        renderWorkerRosterView(currentProject);
    });
}

// ============================================
// DAILY LOG SYSTEM
// ============================================

function getTodayLocal() {
    const now = new Date();
    // Use local timezone instead of UTC to get correct date
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function getTomorrowLocal() {
    const now = new Date();
    now.setDate(now.getDate() + 1);
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
}

function renderDailyLogWorkerCheckboxList(workerRoster, selectedIds) {
    const selected = new Set(selectedIds || []);
    if (!workerRoster.length) {
        return '<p class="text-sm text-gray-500">No workers in the roster. Add workers on the Workers tab, or set the onsite total below and assign names later via Header.</p>';
    }
    return workerRoster.map(worker => {
        const expiredItems = [];
        if (isDateExpired(worker.aheraExpiration)) expiredItems.push('AHERA');
        if (isDateExpired(worker.medicalExpiration)) expiredItems.push('Asbestos Med');
        if (isDateExpired(worker.respiratorFitExpiration)) expiredItems.push('Resp. Fit');
        if (isDateExpired(worker.leadExpiration)) expiredItems.push('Lead Trn');
        if (isDateExpired(worker.leadMedExpiration)) expiredItems.push('Lead Med');
        const expiredWarning = expiredItems.length > 0
            ? `<span class="text-red-600 text-xs font-medium ml-1">(Expired: ${expiredItems.join(', ')})</span>`
            : '';
        return buildModalSelectionOption(
            `daily-log-worker-${worker.id}`,
            'daily-log-worker-checkbox',
            worker.id,
            selected.has(worker.id),
            `${escapeHtml(worker.name)} (${worker.certificationType || 'W'})${expiredWarning}`
        );
    }).join('');
}

function openProjectDailyLogModal(logId) {
    if (!currentProject) {
        showNotification('Project data unavailable.', true);
        return;
    }

    const workerRoster = currentProject.workerRoster || [];
    const existingLog = logId ? (currentProject.dailyLogs || []).find(l => l.id === logId) : null;
    const isEdit = !!existingLog;
    const today = getTodayLocal();
    const selectedIds = (existingLog?.workers || []).map(w => w.id);
    const defaultTotal = existingLog?.workersTotal ?? (selectedIds.length || workerRoster.length || 0);

    closeAllModals();
    const modal = document.createElement('div');
    modal.className = 'modal active';

    modal.innerHTML = `
        <div class="modal-content" style="max-width: 640px;">
            <h3>${isEdit ? 'Edit Daily Log' : 'Create Daily Log'}</h3>
            <form id="daily-log-form" class="space-y-4">
                <p class="text-sm text-gray-600" style="margin-top:0;">Project: ${escapeHtml(currentProject.projectNumber || 'Oversight Project')}</p>
                ${isEdit ? '<p class="text-xs text-gray-500">Selected workers should match the onsite total.</p>' : '<p class="text-xs text-gray-500">You may set the onsite total first and assign workers later via Header.</p>'}
                <div>
                    <label for="daily-log-date" class="block text-sm font-medium text-gray-700 mb-1">Date</label>
                    <input type="date" id="daily-log-date" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" value="${existingLog?.date || today}" required>
                </div>
                <div>
                    <label for="daily-log-inspector" class="block text-sm font-medium text-gray-700 mb-1">Inspector Name</label>
                    <input type="text" id="daily-log-inspector" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" placeholder="Enter inspector name" value="${escapeHtml(existingLog?.inspectorName || (typeof getInspectorProfile === 'function' ? getInspectorProfile() : {}).name || '')}" required>
                </div>
                <div>
                    <label for="daily-log-workers-total" class="block text-sm font-medium text-gray-700 mb-1">Workers Onsite Total</label>
                    <input type="number" id="daily-log-workers-total" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" min="0" value="${defaultTotal}" required>
                </div>
                <div>
                    <p class="block text-sm font-medium text-gray-700 mb-2">Workers on site (names)</p>
                    <div class="modal-selection-box max-h-48 overflow-y-auto">
                        ${renderDailyLogWorkerCheckboxList(workerRoster, selectedIds)}
                    </div>
                </div>
            </form>
            <div class="modal-footer" style="${isEdit ? 'display:flex;justify-content:space-between;align-items:center;' : ''}">
                ${isEdit ? '<button type="button" class="btn btn-danger" id="daily-log-delete-btn">Delete Daily Log</button>' : ''}
                <div style="display:flex;gap:8px;${isEdit ? 'margin-left:auto;' : ''}">
                    <button type="button" class="btn btn-secondary modal-cancel-btn" id="daily-log-cancel-btn">Cancel</button>
                    <button type="submit" form="daily-log-form" class="btn btn-primary modal-save-btn">${isEdit ? 'Save Changes' : 'Create Daily Log'}</button>
                </div>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    let mouseDownOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => { mouseDownOnBackdrop = (e.target === modal); });
    modal.addEventListener('click', (event) => {
        if (event.target === modal && mouseDownOnBackdrop) closeModal();
        mouseDownOnBackdrop = false;
    });
    modal.querySelector('#daily-log-cancel-btn')?.addEventListener('click', closeModal);

    modal.querySelector('#daily-log-delete-btn')?.addEventListener('click', () => {
        if (!existingLog?.id) return;
        const dateLabel = existingLog.date ? formatDateText(existingLog.date) : 'this daily log';
        if (!confirm(`Delete the daily log for ${dateLabel}? This cannot be undone.`)) return;
        currentProject.dailyLogs = (currentProject.dailyLogs || []).filter(log => log.id !== existingLog.id);
        saveCurrentProject();
        showNotification('Daily log deleted.');
        closeModal();
        renderProject();
    });

    const workerCheckboxes = Array.from(modal.querySelectorAll('.daily-log-worker-checkbox'));
    const workersTotalInput = modal.querySelector('#daily-log-workers-total');
    workerCheckboxes.forEach(cb => cb.addEventListener('change', () => {
        const count = workerCheckboxes.filter(c => c.checked).length;
        if (count && document.activeElement !== workersTotalInput) {
            workersTotalInput.value = count;
        }
    }));

    modal.querySelector('#daily-log-form')?.addEventListener('submit', (event) => {
        event.preventDefault();
        const dateValue = modal.querySelector('#daily-log-date').value;
        const inspectorName = modal.querySelector('#daily-log-inspector').value.trim();
        if (!dateValue) { showNotification('Select a date for the daily log.', true); return; }
        if (!inspectorName) { showNotification('Enter an inspector name.', true); return; }

        const selectedWorkerIds = workerCheckboxes.filter(cb => cb.checked).map(cb => cb.value);
        const workersTotal = parseInt(workersTotalInput.value, 10) || 0;
        const selectedCount = selectedWorkerIds.length;

        if (isEdit && workersTotal > 0 && selectedCount !== workersTotal) {
            showNotification(`Select exactly ${workersTotal} worker${workersTotal === 1 ? '' : 's'} to match the onsite total (${selectedCount} selected).`, true);
            return;
        }

        const workersOnsite = selectedWorkerIds.map(id => workerRoster.find(w => w.id === id)).filter(Boolean).map(w => ({
            id: w.id,
            name: w.name,
            certificationType: w.certificationType
        }));

        if (isEdit) {
            existingLog.date = dateValue;
            existingLog.inspectorName = inspectorName;
            existingLog.workers = workersOnsite;
            existingLog.workersTotal = workersTotal;
            // Refresh the snapshot for the (possibly changed) log date.
            existingLog.activeContainments = getActiveContainmentNamesForLog(
                currentProject, { date: dateValue, activeContainments: existingLog.activeContainments });
            saveCurrentProject();
            showNotification('Daily log updated.');
            closeModal();
            renderProject();
            return;
        }

        // Date-aware: backdated logs pick up what was active on that date, not today.
        const activeContainmentNames = getActiveContainmentNamesForLog(currentProject, { date: dateValue });

        const dailyLog = {
            id: generateId(),
            date: dateValue,
            inspectorName,
            workers: workersOnsite,
            workersTotal: workersTotal || workersOnsite.length,
            activeContainments: activeContainmentNames,
            entries: [],
            createdAt: Date.now()
        };

        if (!currentProject.dailyLogs) currentProject.dailyLogs = [];
        currentProject.dailyLogs.push(dailyLog);
        saveCurrentProject();
        if (workersTotal > 0 && selectedCount !== workersTotal) {
            showNotification('Daily log created. Use Header to assign worker names until the count matches the onsite total.');
        } else {
            showNotification('Daily log created.');
        }
        closeModal();
        navigateToSubview('dailyLog');
    });
}

function buildNegativePressureHtml(containments, readingsById) {
    if (!containments.length) return '';
    const readings = readingsById || {};
    return `
        <div class="notice-box notice-box--info" style="display:flex;flex-direction:column;gap:10px;">
            <div>
                <p style="margin:0;font-weight:600;color:var(--text);text-transform:none;letter-spacing:0;">Negative Pressure Readings (Optional)</p>
                <p style="margin:6px 0 0;">Record negative pressure in Inches of Water Column (inWC) for each containment in Active Abatement.</p>
            </div>
            ${containments.map(c => {
                const val = readings[c.id];
                const valueAttr = val !== undefined && val !== null && val !== '' ? ` value="${val}"` : '';
                return `
                <div class="np-row">
                    <label class="np-name">${escapeHtml(getContainmentDisplayName(c.name || 'Containment'))}</label>
                    <input type="number"
                        class="negative-pressure-input np-input"
                        data-containment-id="${c.id}"
                        data-containment-name="${escapeHtml(c.name || 'Containment')}"
                        step="0.0001"
                        max="0"
                        placeholder="-0.00"${valueAttr}>
                    <span class="np-unit">inWC</span>
                </div>`;
            }).join('')}
        </div>
    `;
}

function bytesFromImportedPhotoData(photoData) {
    if (!photoData) return null;
    const raw = photoData.data;
    if (raw instanceof Uint8Array) return raw;
    if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
    if (Array.isArray(raw)) return new Uint8Array(raw);
    if (raw && raw.type === 'Buffer' && Array.isArray(raw.data)) return new Uint8Array(raw.data);
    if (photoData.base64) {
        const bin = atob(photoData.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        return bytes;
    }
    return null;
}

function convertedImageToFile(converted, originalName) {
    const mime = converted.mimeType || 'image/jpeg';
    const jpgName = (originalName || 'photo').replace(/\.hei[cf]$/i, '.jpg');
    if (Array.isArray(converted.data) && converted.data.length > 0) {
        const blob = new Blob([new Uint8Array(converted.data)], { type: mime });
        return new File([blob], jpgName, { type: mime });
    }
    if (converted.base64) {
        const bin = atob(converted.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
        const blob = new Blob([bytes], { type: mime });
        return new File([blob], jpgName, { type: mime });
    }
    return null;
}

// HEIC/HEIF is an ISO-BMFF container: bytes 4-7 are "ftyp" followed by a
// brand. Sniffing catches HEIC data that arrives under a .jpg name or with a
// blank MIME type (common on Windows, which has no built-in HEIC type).
async function fileLooksLikeHeic(file) {
    try {
        const head = new Uint8Array(await file.slice(0, 12).arrayBuffer());
        if (head.length < 12) return false;
        const ascii = (a, b) => String.fromCharCode(...head.slice(a, b));
        if (ascii(4, 8) !== 'ftyp') return false;
        const brand = ascii(8, 12).toLowerCase();
        return brand.includes('hei') || brand.includes('hev') || brand === 'mif1' || brand === 'msf1';
    } catch {
        return false;
    }
}

async function preparePhotoFilesForUpload(files) {
    const out = [];
    for (const file of files) {
        let useFile = file;
        const ext = (file.name || '').split('.').pop()?.toLowerCase() || '';
        const isHeic = ext === 'heic' || ext === 'heif' || file.type === 'image/heic' || file.type === 'image/heif'
            || await fileLooksLikeHeic(file);
        if (isHeic && window.electronAPI?.convertImageForUpload) {
            try {
                const buf = await file.arrayBuffer();
                const converted = await window.electronAPI.convertImageForUpload(Array.from(new Uint8Array(buf)), file.name);
                if (converted?.success) {
                    const convertedFile = convertedImageToFile(converted, file.name);
                    if (convertedFile) {
                        useFile = convertedFile;
                    } else {
                        showNotification('HEIC could not be converted; save as JPEG from Photos and retry.', true);
                        continue;
                    }
                } else {
                    showNotification(converted?.error || 'HEIC could not be converted; save as JPEG from Photos and retry.', true);
                    continue;
                }
            } catch {
                showNotification('HEIC could not be converted; save as JPEG from Photos and retry.', true);
                continue;
            }
        }
        out.push(useFile);
    }
    return out;
}

function bindLogPhotoPreviews(container, getFiles, setFiles) {
    const render = () => {
        const files = getFiles();
        container.innerHTML = files.map((f, i) => `
            <div class="relative inline-block">
                <img src="${URL.createObjectURL(f)}" class="log-photo-preview" alt="Preview">
                <button type="button" class="absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full text-xs leading-none hover:bg-red-600" data-photo-index="${i}">&times;</button>
            </div>
        `).join('');
        container.querySelectorAll('[data-photo-index]').forEach(btn => {
            btn.addEventListener('click', () => {
                const idx = parseInt(btn.dataset.photoIndex, 10);
                const next = getFiles().slice();
                next.splice(idx, 1);
                setFiles(next);
                render();
            });
        });
    };
    return render;
}

function formatPhoneImportDisplayDate(dateStr) {
    if (!dateStr) return '';
    const trimmed = String(dateStr).trim();
    if (!trimmed) return '';
    const isoMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(trimmed);
    let date;
    if (isoMatch) {
        date = new Date(Number(isoMatch[1]), Number(isoMatch[2]) - 1, Number(isoMatch[3]));
    } else {
        date = new Date(trimmed);
    }
    if (isNaN(date.getTime())) return trimmed;
    return date.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function openPhoneImportModal(logDate, onImportComplete) {
    if (!window.electronAPI?.detectPhoneDevices) {
        showNotification('Phone import is not available in this version.', true);
        return;
    }

    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.style.zIndex = '10001';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 880px;">
            <h3>Import Photos from Phone</h3>
            <div id="phone-import-countdown" class="text-sm text-gray-500 text-center" style="min-height:20px;margin:8px 0 4px;"></div>
            <div id="phone-import-body" style="min-height: 120px;">
                <div class="flex items-center justify-center py-8">
                    <div class="text-center">
                        <div style="width:40px;height:40px;border:3px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto;"></div>
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="phone-import-cancel">Cancel</button>
                <button type="button" class="btn btn-primary" id="phone-import-btn" disabled style="display:none;">Import Selected</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);
    const body = modal.querySelector('#phone-import-body');
    const countdownEl = modal.querySelector('#phone-import-countdown');
    const importBtn = modal.querySelector('#phone-import-btn');
    const cancelBtn = modal.querySelector('#phone-import-cancel');

    let loadingStartMs = 0;
    let countdownTimer = null;
    const previewBlobUrls = new Map();
    const loadedThumbnails = new Map();
    const tileByPath = new Map();

    // The listing call returns everything in one blocking shot with no progress
    // signal, so a fake "~Xs left" ETA was always wrong. Show a measured count-up
    // elapsed time instead — it's accurate by definition.
    function formatElapsed(ms) {
        const totalSec = Math.max(0, Math.round((Number(ms) || 0) / 1000));
        if (totalSec < 60) return `Loading photos… ${totalSec}s`;
        const minutes = Math.floor(totalSec / 60);
        const seconds = totalSec % 60;
        return `Loading photos… ${minutes}m ${String(seconds).padStart(2, '0')}s`;
    }

    function formatPreviewProgress(completed, total) {
        const done = Math.max(0, Number(completed) || 0);
        const count = Math.max(0, Number(total) || 0);
        if (count <= 0) return 'Loading previews…';
        if (done >= count) return 'Finishing up…';
        return `Loading previews… ${done} / ${count}`;
    }

    function setPreviewProgress(completed, total) {
        if (!countdownEl) return;
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        loadingStartMs = 0;
        countdownEl.textContent = formatPreviewProgress(completed, total);
    }

    function updateElapsedDisplay() {
        if (!countdownEl || !loadingStartMs) return;
        countdownEl.textContent = formatElapsed(Date.now() - loadingStartMs);
    }

    function startLoadingTimer() {
        loadingStartMs = Date.now();
        if (!countdownTimer) countdownTimer = setInterval(updateElapsedDisplay, 250);
        updateElapsedDisplay();
    }

    function hideCountdown() {
        if (countdownTimer) {
            clearInterval(countdownTimer);
            countdownTimer = null;
        }
        loadingStartMs = 0;
        if (countdownEl) countdownEl.textContent = '';
    }

    const unsubscribePreviewProgress = window.electronAPI.onPhoneImportPreviewProgress?.((payload) => {
        if (!payload) return;
        if (payload.phase === 'shell' && typeof payload.completed === 'number' && typeof payload.total === 'number') {
            setPreviewProgress(payload.completed, payload.total);
        }
        if (payload.photo?.path) {
            showPhotoPreview(payload.photo, { allowReplace: true });
        }
        if (payload.phase === 'shell' && payload.completed >= payload.total) {
            hideCountdown();
        }
    }) || (() => {});

    const closeModal = () => {
        unsubscribePreviewProgress();
        if (countdownTimer) clearInterval(countdownTimer);
        for (const url of previewBlobUrls.values()) URL.revokeObjectURL(url);
        modal.remove();
    };

    cancelBtn.addEventListener('click', closeModal);
    let mouseDownOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => { mouseDownOnBackdrop = (e.target === modal); });
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) closeModal();
        mouseDownOnBackdrop = false;
    });

    let selectedDevice = null;
    let selectedDeviceInfo = null;
    let photoList = [];
    let selectedPhotoPaths = new Set();
    let driversInstalled = false;

    function buildDeviceListForPick(quickDevices, detectDevices) {
        const out = (quickDevices || []).map((d) => ({
            name: d.name,
            backend: 'mtp',
            type: d.type || '',
        }));
        for (const d of detectDevices || []) {
            if (d.backend !== 'libimobiledevice' || !d.udid) continue;
            const duplicate = out.some((existing) => existing.backend === 'libimobiledevice' && existing.udid === d.udid);
            if (!duplicate) out.push({ name: d.name, backend: 'libimobiledevice', udid: d.udid });
        }
        if (out.length > 0) return out;
        return detectDevices || [];
    }

    function pickPhoneDevice(devices) {
        if (!Array.isArray(devices) || devices.length === 0) return null;
        const mtp = devices.find((d) => d.backend === 'mtp');
        const imobile = devices.find((d) => d.backend === 'libimobiledevice');

        if (mtp) {
            const useImobileImport = !!(imobile && driversInstalled && imobile.udid);
            return {
                name: mtp.name,
                backend: 'mtp',
                udid: imobile?.udid || null,
                listBackend: 'mtp',
                importBackend: useImobileImport ? 'libimobiledevice' : 'mtp',
            };
        }

        if (imobile && driversInstalled) {
            return {
                name: imobile.name,
                backend: 'libimobiledevice',
                udid: imobile.udid,
                listBackend: 'libimobiledevice',
                importBackend: 'libimobiledevice',
            };
        }
        return imobile || devices[0];
    }

    function phoneDeviceOptions(forImport = false) {
        if (!selectedDeviceInfo) return null;
        const preferredBackend = forImport
            ? (selectedDeviceInfo.importBackend || selectedDeviceInfo.backend)
            : (selectedDeviceInfo.listBackend || selectedDeviceInfo.backend);
        const useImobile = preferredBackend === 'libimobiledevice' && selectedDeviceInfo.udid;
        return {
            backend: useImobile ? 'libimobiledevice' : 'mtp',
            udid: selectedDeviceInfo.udid || null,
        };
    }

    function phoneBackendLabel(backend) {
        if (backend === 'libimobiledevice') return 'Trusted USB';
        return 'Photos USB';
    }

    function normalizePhonePhotoPath(photoPath) {
        return String(photoPath || '').replace(/\//g, '\\');
    }

    function showError(msg, retryFn) {
        hideCountdown();
        body.innerHTML = `
            <div class="text-center py-6">
                <div class="text-red-600 text-sm mb-3">${escapeHtml(msg)}</div>
                ${retryFn ? '<button type="button" class="btn btn-secondary btn-sm" id="phone-retry-btn">Retry</button>' : ''}
            </div>
        `;
        if (retryFn) {
            body.querySelector('#phone-retry-btn')?.addEventListener('click', retryFn);
        }
    }

    function showNoDevice() {
        hideCountdown();
        body.innerHTML = `
            <div class="text-center py-6">
                <div class="text-sm text-gray-700 mb-2" style="font-weight:600;">No phone detected</div>
                <div class="text-sm text-gray-500 mb-4" style="max-width:360px;margin:0 auto;line-height:1.6;">
                    1. Connect your iPhone via USB<br>
                    2. Unlock the phone<br>
                    3. Tap <strong>Trust</strong> for fast import, or <strong>Allow</strong> for photos-only access<br>
                    4. Wait a few seconds, then retry
                </div>
                <button type="button" class="btn btn-primary btn-sm" id="phone-retry-btn">Retry Detection</button>
            </div>
        `;
        body.querySelector('#phone-retry-btn')?.addEventListener('click', detectDevices);
    }

    function formatPhoneImportTimeLabel(photo) {
        const raw = photo?.dateTaken || '';
        if (raw && /\d{1,2}:\d{2}/.test(raw)) {
            const match = raw.match(/(\d{1,2}:\d{2}\s*(?:AM|PM|am|pm)?)/);
            if (match) return match[1].trim();
        }
        const dateOnly = formatPhoneImportDisplayDate(photo?.date || '');
        return dateOnly || 'Photo';
    }

    function syncPhotoTileSelection() {
        body.querySelectorAll('.phone-import-tile').forEach(tile => {
            const photoPath = tile.dataset.path;
            tile.dataset.selected = selectedPhotoPaths.has(photoPath) ? 'true' : 'false';
        });
    }

    function indexPhotoTiles() {
        tileByPath.clear();
        body.querySelectorAll('.phone-import-tile').forEach((tile) => {
            tileByPath.set(normalizePhonePhotoPath(tile.dataset.path), tile);
        });
    }

    function findPhotoTile(photoPath, photoIndex) {
        if (Number.isInteger(photoIndex) && photoIndex >= 0) {
            const byIndex = body.querySelector(`.phone-import-tile[data-index="${photoIndex}"]`);
            if (byIndex) return byIndex;
        }
        const norm = normalizePhonePhotoPath(photoPath);
        const mapped = tileByPath.get(norm);
        if (mapped) return mapped;
        const baseName = norm.split('\\').pop()?.toLowerCase();
        if (baseName) {
            for (const [key, tile] of tileByPath.entries()) {
                if (key.split('\\').pop()?.toLowerCase() === baseName) return tile;
            }
        }
        const listIndex = photoList.findIndex((p) => normalizePhonePhotoPath(p.path) === norm);
        if (listIndex >= 0) {
            return body.querySelector(`.phone-import-tile[data-index="${listIndex}"]`);
        }
        return null;
    }

    function isPreviewDisplayed(photoPath, photoIndex) {
        const tile = findPhotoTile(photoPath, photoIndex);
        return tile?.querySelector('.phone-import-thumb-img')?.classList.contains('loaded') === true;
    }

    function applyPreviewToTile(photoPath, src, photoIndex) {
        const tile = findPhotoTile(photoPath, photoIndex);
        if (!tile) return false;
        const img = tile.querySelector('.phone-import-thumb-img');
        if (!img) return false;
        img.src = src;
        img.classList.add('loaded');
        return true;
    }

    function resolvePhotoIndex(photo) {
        if (Number.isInteger(photo?.index) && photo.index >= 0) return photo.index;
        return photoList.findIndex((p) => normalizePhonePhotoPath(p.path) === normalizePhonePhotoPath(photo.path));
    }

    async function showPhotoPreview(photo, { allowReplace = false } = {}) {
        if (!photo?.path) return false;
        const photoIndex = resolvePhotoIndex(photo);
        if (!allowReplace && isPreviewDisplayed(photo.path, photoIndex)) return true;

        if (photo.thumbBase64) {
            const mimeType = photo.thumbMimeType || photo.previewMimeType || 'image/jpeg';
            const src = `data:${mimeType};base64,${photo.thumbBase64}`;
            if (applyPreviewToTile(photo.path, src, photoIndex)) {
                loadedThumbnails.set(normalizePhonePhotoPath(photo.path), {
                    path: photo.path,
                    success: true,
                    base64: photo.thumbBase64,
                    mimeType,
                });
                return true;
            }
            return false;
        }

        if (photo.previewPath) {
            return loadPreviewFromPath(photo.path, photo.previewPath, photoIndex, allowReplace);
        }
        return false;
    }

    async function loadPreviewFromPath(photoPath, previewPath, photoIndex, allowReplace = false) {
        const norm = normalizePhonePhotoPath(photoPath);
        if (!allowReplace && isPreviewDisplayed(photoPath, photoIndex)) return true;
        const reader = window.electronAPI?.readPhonePreview || window.electronAPI?.readImportedPhoto;
        if (!reader) return false;
        try {
            const result = await reader(previewPath);
            if (!result?.success) return false;
            let src;
            if (result.base64) {
                src = `data:${result.mimeType || 'image/jpeg'};base64,${result.base64}`;
            } else if (result.data) {
                const blob = new Blob([new Uint8Array(result.data)], { type: 'image/jpeg' });
                const url = URL.createObjectURL(blob);
                previewBlobUrls.set(norm, url);
                src = url;
            } else {
                return false;
            }
            if (!applyPreviewToTile(photoPath, src, photoIndex)) {
                return false;
            }
            loadedThumbnails.set(norm, {
                path: photoPath,
                success: true,
                blobUrl: src.startsWith('blob:') ? src : undefined,
                base64: result.base64,
                mimeType: result.mimeType || 'image/jpeg',
            });
            return true;
        } catch (err) {
            console.warn('Preview load failed:', err);
            return false;
        }
    }

    function seedShellPreviewsFromList() {
        photoList.forEach((photo, index) => {
            if (!photo?.thumbBase64) return;
            showPhotoPreview({ ...photo, index });
        });
    }

    async function loadHighResPreviews(photos) {
        if (!Array.isArray(photos) || photos.length === 0) return;
        if (!selectedDevice) return;

        const missing = photos.filter((photo) => photo?.path && !photo.thumbBase64);
        const withEmbedded = photos.length - missing.length;
        if (withEmbedded > 0) {
            seedShellPreviewsFromList();
        }
        if (missing.length === 0) {
            hideCountdown();
            applyThumbnailSources();
            return;
        }

        setPreviewProgress(withEmbedded, photos.length);

        let result = null;
        if (typeof window.electronAPI?.loadPhonePhotoPreviews === 'function') {
            try {
                result = await window.electronAPI.loadPhonePhotoPreviews(
                    selectedDevice,
                    missing,
                    phoneDeviceOptions()
                );
            } catch (err) {
                console.warn('loadPhonePhotoPreviews failed:', err);
            }
        }

        if (result?.success && Array.isArray(result.photos)) {
            for (const photo of result.photos) {
                if (!photo?.thumbBase64 && !photo?.previewPath) continue;
                await showPhotoPreview(photo, { allowReplace: true });
            }
        } else if (typeof window.electronAPI?.getPhonePhotoThumbnails === 'function') {
            try {
                const paths = missing.map((photo) => photo.path).filter(Boolean);
                const thumbResult = await window.electronAPI.getPhonePhotoThumbnails(
                    selectedDevice,
                    paths,
                    phoneDeviceOptions()
                );
                if (thumbResult?.success && Array.isArray(thumbResult.thumbnails)) {
                    for (let index = 0; index < thumbResult.thumbnails.length; index += 1) {
                        const thumb = thumbResult.thumbnails[index];
                        if (!thumb?.success || !thumb.base64) continue;
                        const photoIndex = photos.findIndex((p) => normalizePhonePhotoPath(p.path) === normalizePhonePhotoPath(thumb.path));
                        await showPhotoPreview({
                            path: thumb.path,
                            thumbBase64: thumb.base64,
                            thumbMimeType: thumb.mimeType || 'image/jpeg',
                            index: photoIndex >= 0 ? photoIndex : index,
                        }, { allowReplace: true });
                    }
                }
            } catch (err) {
                console.warn('getPhonePhotoThumbnails fallback failed:', err);
            }
        }

        applyThumbnailSources();
        hideCountdown();
    }

    function applyThumbnailSources() {
        body.querySelectorAll('.phone-import-tile').forEach((tile) => {
            const photoPath = tile.dataset.path;
            const thumb = loadedThumbnails.get(normalizePhonePhotoPath(photoPath));
            const img = tile.querySelector('.phone-import-thumb-img');
            if (!img || !thumb) return;
            if (thumb.blobUrl) {
                img.src = thumb.blobUrl;
            } else if (thumb.base64) {
                img.src = `data:${thumb.mimeType || 'image/jpeg'};base64,${thumb.base64}`;
            } else {
                return;
            }
            img.classList.add('loaded');
        });
    }

    function togglePhotoSelection(photoPath) {
        if (!photoPath) return;
        if (selectedPhotoPaths.has(photoPath)) selectedPhotoPaths.delete(photoPath);
        else selectedPhotoPaths.add(photoPath);
        syncPhotoTileSelection();
        updateImportBtn();
    }

    function renderPhotoGrid() {
        if (photoList.length === 0) {
            hideCountdown();
            body.innerHTML = `
                <div class="text-center py-6">
                    <div class="text-sm text-gray-700 mb-1" style="font-weight:600;">No photos found for ${escapeHtml(formatPhoneImportDisplayDate(logDate))}</div>
                    <div class="text-sm text-gray-500 mb-3">No photos were found for this date. Try Show All Photos, or confirm you tapped Allow when the phone asked to access photos.</div>
                    <button type="button" class="btn btn-secondary btn-sm" id="phone-list-all-btn">Show All Photos</button>
                </div>
            `;
            body.querySelector('#phone-list-all-btn')?.addEventListener('click', () => listPhotos(null));
            importBtn.style.display = 'none';
            return;
        }

        const grid = photoList.map((p, index) => {
            const selected = selectedPhotoPaths.has(p.path);
            return `<button type="button" class="phone-import-tile" data-index="${index}" data-path="${escapeHtml(p.path)}" data-selected="${selected ? 'true' : 'false'}" aria-pressed="${selected ? 'true' : 'false'}">
                <div class="phone-import-thumb">
                    <img class="phone-import-thumb-img" alt="${escapeHtml(p.name || 'Photo')}">
                    <div class="phone-import-thumb-loading" aria-hidden="true"></div>
                    <span class="phone-import-check" aria-hidden="true">&#10003;</span>
                </div>
                <div class="phone-import-meta">
                    <span class="phone-import-time">${escapeHtml(formatPhoneImportTimeLabel(p))}</span>
                </div>
            </button>`;
        }).join('');

        body.innerHTML = `
            <div class="flex justify-end gap-2 mb-2">
                <button type="button" class="btn-link text-xs" id="phone-select-all">Select All</button>
                <button type="button" class="btn-link text-xs" id="phone-deselect-all">Deselect All</button>
            </div>
            <div class="phone-import-grid">${grid}</div>
        `;

        importBtn.style.display = '';
        updateImportBtn();

        body.querySelectorAll('.phone-import-tile').forEach(tile => {
            tile.addEventListener('click', () => togglePhotoSelection(tile.dataset.path));
        });

        body.querySelector('#phone-select-all')?.addEventListener('click', () => {
            photoList.forEach(p => selectedPhotoPaths.add(p.path));
            syncPhotoTileSelection();
            updateImportBtn();
        });
        body.querySelector('#phone-deselect-all')?.addEventListener('click', () => {
            selectedPhotoPaths.clear();
            syncPhotoTileSelection();
            updateImportBtn();
        });

        indexPhotoTiles();
        seedShellPreviewsFromList();
        applyThumbnailSources();
    }

    function updateImportBtn() {
        const count = selectedPhotoPaths.size;
        importBtn.disabled = count === 0;
        importBtn.textContent = count > 0 ? `Import ${count} Photo${count !== 1 ? 's' : ''}` : 'Import Selected';
    }

    async function loadPhonePhotosViaQuickList() {
        if (typeof window.electronAPI?.quickListPhonePhotos !== 'function') return null;
        try {
            return await window.electronAPI.quickListPhonePhotos(logDate);
        } catch (err) {
            const message = String(err?.message || err || '');
            if (/no handler registered/i.test(message)) {
                console.warn('quick-list-phone-photos unavailable; using detect + list fallback');
                return null;
            }
            throw err;
        }
    }

    async function detectDevices() {
        startLoadingTimer();
        body.innerHTML = `
            <div class="flex items-center justify-center py-8">
                <div class="text-center">
                    <div style="width:40px;height:40px;border:3px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto;"></div>
                </div>
            </div>
        `;
        try {
            const quickResult = await loadPhonePhotosViaQuickList();
            if (quickResult) {
                if (!quickResult.success) {
                    showError(quickResult.error || 'Failed to connect to phone', detectDevices);
                    return;
                }
                if (!quickResult.devices || quickResult.devices.length === 0) {
                    showNoDevice();
                    return;
                }
                if (quickResult.phoneLocked) {
                    showError(quickResult.error || 'iPhone storage is not accessible. Unlock your iPhone, tap "Allow" if asked, then retry.', detectDevices);
                    return;
                }
                let detectForUdid = { devices: [] };
                try {
                    detectForUdid = await window.electronAPI.detectPhoneDevices();
                } catch { /* ignore */ }
                const mergedDevices = buildDeviceListForPick(
                    quickResult.devices,
                    detectForUdid.success ? detectForUdid.devices : []
                );
                selectedDeviceInfo = pickPhoneDevice(mergedDevices);
                selectedDevice = quickResult.deviceName || selectedDeviceInfo?.name;
                photoList = quickResult.photos || [];
                selectedPhotoPaths.clear();
                loadedThumbnails.clear();
                renderPhotoGrid();
                loadHighResPreviews(photoList);
                return;
            }

            const result = await window.electronAPI.detectPhoneDevices();
            if (!result.success) {
                showError(result.error || 'Failed to detect devices', detectDevices);
                return;
            }
            if (!result.devices || result.devices.length === 0) {
                showNoDevice();
                return;
            }
            selectedDeviceInfo = pickPhoneDevice(result.devices);
            selectedDevice = selectedDeviceInfo.name;
            await listPhotos(logDate);
        } catch (err) {
            showError(err.message || 'Failed to detect devices', detectDevices);
        }
    }

    function renderLoadingState() {
        body.innerHTML = `
            <div class="flex items-center justify-center py-8">
                <div style="width:32px;height:32px;border:3px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto;"></div>
            </div>
        `;
    }

    async function listPhotos(dateFilter) {
        const listOpts = phoneDeviceOptions();
        startLoadingTimer();
        renderLoadingState();
        try {
            const result = await window.electronAPI.listPhonePhotos(selectedDevice, dateFilter || '', listOpts);
            if (!result.success) {
                showError(result.error || 'Failed to load photos', () => listPhotos(dateFilter));
                return;
            }
            if (result.phoneLocked) {
                showError(result.error || 'iPhone storage is not accessible. Unlock your iPhone, tap "Allow" if asked, then retry.', () => listPhotos(dateFilter));
                return;
            }
            photoList = result.photos || [];
            if (result.backend && selectedDeviceInfo) {
                selectedDeviceInfo.backend = result.backend;
            }
            selectedPhotoPaths.clear();
            loadedThumbnails.clear();

            renderPhotoGrid();

            if (photoList.length > 0) {
                loadHighResPreviews(photoList);
            } else {
                hideCountdown();
            }
        } catch (err) {
            showError(err.message || 'Failed to load photos', () => listPhotos(dateFilter));
        }
    }

    async function doImport() {
        const paths = Array.from(selectedPhotoPaths);
        if (paths.length === 0) return;

        importBtn.disabled = true;
        importBtn.textContent = 'Importing...';
        cancelBtn.disabled = true;

        body.innerHTML = `
            <div class="text-center py-6">
                <div class="text-sm text-gray-700 mb-3">Importing ${paths.length} photo${paths.length !== 1 ? 's' : ''}...</div>
                <div style="width:100%;max-width:300px;height:8px;background:#e5e7eb;border-radius:4px;margin:0 auto;overflow:hidden;">
                    <div id="phone-import-progress" style="width:10%;height:100%;background:#6366f1;border-radius:4px;transition:width 0.3s;"></div>
                </div>
                <div id="phone-import-status" class="text-xs text-gray-400 mt-2">Copying files from device...</div>
            </div>
        `;

        const progressBar = modal.querySelector('#phone-import-progress');
        const statusEl = modal.querySelector('#phone-import-status');
        const setProgress = (pct, text) => {
            if (progressBar) progressBar.style.width = `${Math.max(0, Math.min(100, pct))}%`;
            if (statusEl && text) statusEl.textContent = text;
        };

        // Live per-photo progress from the main process: copying 5-65%,
        // converting 65-85%; the read-back loop below covers 85-100%.
        const unsubscribeImportProgress = window.electronAPI.onPhoneImportProgress?.((p) => {
            if (!p || !p.total) return;
            if (p.phase === 'copying') {
                const pct = 5 + (60 * (Number(p.completed) || 0) / p.total);
                const attempt = Number(p.attempt) > 1 ? ` (retry ${p.attempt - 1})` : '';
                const current = Math.min(p.total, (Number(p.completed) || 0) + 1);
                setProgress(pct, `Copying photo ${current} of ${p.total} from phone${attempt}…`);
            } else if (p.phase === 'processing') {
                const pct = 65 + (20 * (Number(p.completed) || 0) / p.total);
                setProgress(pct, `Converting photo ${p.completed} of ${p.total}…`);
            }
        }) || (() => {});

        try {
            let result;
            try {
                result = await window.electronAPI.importPhonePhotos(selectedDevice, paths, phoneDeviceOptions(true));
            } finally {
                unsubscribeImportProgress();
            }
            if (!result.success) {
                showError(result.error || 'Import failed');
                cancelBtn.disabled = false;
                return;
            }

            const imported = result.imported || [];
            if (imported.length === 0) {
                showError('No files were imported. ' + ((result.errors || []).join('; ') || 'Unknown error.'));
                cancelBtn.disabled = false;
                return;
            }

            setProgress(85, 'Reading imported files...');

            const files = [];
            for (let i = 0; i < imported.length; i++) {
                try {
                    const photoData = await window.electronAPI.readImportedPhoto(imported[i].localPath);
                    const arr = bytesFromImportedPhotoData(photoData);
                    if (photoData.success && arr && arr.length > 0) {
                        const ext = (photoData.name || '').split('.').pop()?.toLowerCase() || 'jpg';
                        const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif' };
                        const mime = mimeMap[ext] || photoData.mimeType || 'image/jpeg';
                        const blob = new Blob([arr], { type: mime });
                        const file = new File([blob], photoData.name || `photo_${i}.jpg`, { type: mime });
                        files.push(file);
                    }
                } catch (readErr) {
                    console.error('Failed to read imported photo:', readErr);
                }
                if (progressBar) progressBar.style.width = (85 + (15 * (i + 1) / imported.length)) + '%';
            }

            if (files.length === 0) {
                showError('Failed to read imported files.');
                cancelBtn.disabled = false;
                return;
            }

            if (progressBar) progressBar.style.width = '100%';
            if (statusEl) statusEl.textContent = `${files.length} photo${files.length !== 1 ? 's' : ''} imported successfully!`;

            const errMsg = (result.errors || []).length > 0 ? ` (${result.errors.length} failed)` : '';

            setTimeout(async () => {
                closeModal();
                if (onImportComplete) {
                    try {
                        await onImportComplete(files);
                    } catch (handoffErr) {
                        showNotification(handoffErr?.message || 'Failed to attach imported photos.', true);
                    }
                }
                showNotification(`${files.length} photo${files.length !== 1 ? 's' : ''} imported from phone${errMsg}.`);
            }, 600);
        } catch (err) {
            showError(err.message || 'Import failed');
            cancelBtn.disabled = false;
        }
    }

    importBtn.addEventListener('click', doImport);

    async function initPhoneImport() {
        try {
            if (typeof window.electronAPI?.checkAppleDrivers === 'function') {
                const driverCheck = await window.electronAPI.checkAppleDrivers();
                driversInstalled = driverCheck?.status === 'installed';
            }
        } catch (err) {
            console.warn('Apple driver check failed:', err);
        }
        await detectDevices();
    }

    initPhoneImport();
}

// macOS has no Wi-Fi Direct bridge, so the import modals receive over AirDrop
// there. The main process decides (start result has mode: 'airdrop'); this is
// only used to pick the placeholder shown before that answer arrives.
function isMacDesktop() {
    return /Mac/i.test(navigator.platform || '');
}

/** AirDrop instructions shown in the import modals when mode is 'airdrop'. */
function airdropInstructionsHtml(macName, { title, shareStep, arrivalStep }) {
    const target = macName ? `<strong>${escapeHtml(macName)}</strong>` : 'this Mac';
    return `
        <div style="padding:1rem 1.25rem;background:#f9fafb;border:1px solid #e5e7eb;border-radius:0.5rem;margin-bottom:1.25rem;">
            <p class="text-sm font-semibold text-gray-700 mb-2">${escapeHtml(title)}</p>
            <ol class="text-sm text-gray-600" style="list-style:decimal;padding-left:1.25rem;line-height:1.9;margin:0;">
                <li>${shareStep}</li>
                <li>Tap <strong>AirDrop</strong>, then choose ${target}.</li>
                <li>${escapeHtml(arrivalStep)}</li>
            </ol>
            <p class="text-xs text-gray-400" style="margin:0.5rem 0 0;">AirDrop saves to this Mac&rsquo;s Downloads folder; the originals stay there.</p>
        </div>
    `;
}

async function openWirelessPhotoImportModal(onImportComplete, logDate = null) {
    if (!window.electronAPI?.startWirelessImport) {
        showNotification('Wireless import is not available in this version.', true);
        return;
    }

    const onMac = isMacDesktop();
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.style.zIndex = '10001';
    modal.innerHTML = `
        <div class="modal-content" style="max-width:700px;">
            <h3>Import Photos</h3>
            <div id="wireless-body" style="min-height:200px;">
                <div class="flex items-center justify-center py-10">
                    <div class="text-center">
                        <div style="width:40px;height:40px;border:3px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;margin:0 auto;"></div>
                        <p class="text-sm text-gray-500 mt-3">${onMac ? 'Getting ready to receive photos' : 'Starting wireless connection'}&#8230;</p>
                        ${onMac ? '' : '<p class="text-xs mt-3" style="color:#d97706;max-width:260px;margin-left:auto;margin-right:auto;">&#128246; Make sure Wi-Fi is turned <strong>ON</strong> on your phone before scanning the QR code.</p>'}
                    </div>
                </div>
            </div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="wireless-cancel">Cancel</button>
                ${onMac ? '' : '<button type="button" id="wireless-switch-wired" style="margin:0 0.5rem;padding:6px 14px;font-size:0.8rem;color:#6b7280;background:#fff;border:1px solid #d1d5db;border-radius:6px;cursor:pointer;white-space:nowrap;">&#128241; USB Cable Instead</button>'}
                <button type="button" class="btn btn-primary" id="wireless-done" disabled>Done (0 photos received)</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const body        = modal.querySelector('#wireless-body');
    const cancelBtn   = modal.querySelector('#wireless-cancel');
    const doneBtn     = modal.querySelector('#wireless-done');

    let receivedPhotos = [];
    let unsubscribeReceived = () => {};
    let stopped = false;
    let connPollTimer = null;
    let qr2FallbackTimer = null;

    const stopImport = async () => {
        if (stopped) return;
        stopped = true;
        unsubscribeReceived();
        if (connPollTimer) { clearInterval(connPollTimer); connPollTimer = null; }
        if (qr2FallbackTimer) { clearTimeout(qr2FallbackTimer); qr2FallbackTimer = null; }
        try { await window.electronAPI.stopWirelessImport?.(); } catch { /* ignore */ }
    };

    const closeModal = async () => {
        await stopImport();
        modal.remove();
    };

    cancelBtn.addEventListener('click', closeModal);

    modal.querySelector('#wireless-switch-wired')?.addEventListener('click', async () => {
        await closeModal();
        openPhoneImportModal(logDate || getTodayLocal(), onImportComplete);
    });

    let mouseDownOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => { mouseDownOnBackdrop = (e.target === modal); });
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) closeModal();
        mouseDownOnBackdrop = false;
    });

    function updateDoneBtn() {
        const count = receivedPhotos.length;
        doneBtn.disabled = count === 0;
        doneBtn.textContent = count === 0
            ? 'Done (0 photos received)'
            : `Done \u2014 Import ${count} photo${count !== 1 ? 's' : ''}`;
    }

    function addReceivedThumbnail(photo) {
        const grid  = modal.querySelector('#wireless-received-grid');
        const badge = modal.querySelector('#wireless-received-badge');
        if (!grid) return;

        const tile = document.createElement('div');
        tile.title = photo.name;
        tile.style.cssText = 'width:72px;height:72px;border-radius:0.4rem;overflow:hidden;background:#f3f4f6;flex-shrink:0;display:flex;align-items:center;justify-content:center;border:1px solid #e5e7eb;';
        tile.innerHTML = '<div style="width:20px;height:20px;border:2px solid #e5e7eb;border-top-color:#6366f1;border-radius:50%;animation:spin 0.8s linear infinite;"></div>';
        grid.appendChild(tile);

        window.electronAPI.readImportedPhoto(photo.localPath).then((photoData) => {
            if (photoData?.success) {
                const arr = bytesFromImportedPhotoData(photoData);
                if (arr && arr.length > 0) {
                    const blob = new Blob([arr], { type: photoData.mimeType || 'image/jpeg' });
                    const url  = URL.createObjectURL(blob);
                    tile.innerHTML = `<img src="${url}" style="width:100%;height:100%;object-fit:cover;" alt="${escapeHtml(photo.name)}">`;
                    const revoke = () => URL.revokeObjectURL(url);
                    cancelBtn.addEventListener('click', revoke, { once: true });
                    doneBtn.addEventListener('click', revoke, { once: true });
                }
            }
        }).catch(() => {
            tile.textContent = '\uD83D\uDCF7';
            tile.style.fontSize = '1.5rem';
        });
    }

    function refreshReceivedGrid() {
        const grid = modal.querySelector('#wireless-received-grid');
        const badge = modal.querySelector('#wireless-received-badge');
        if (!grid) return;
        const count = receivedPhotos.length;
        if (badge) {
            badge.textContent = count === 0
                ? 'Waiting for photos\u2026'
                : `${count} photo${count !== 1 ? 's' : ''} received \u2014 select Done when finished`;
        }
        grid.innerHTML = '';
        receivedPhotos.forEach((photo) => addReceivedThumbnail(photo));
    }

    // Subscribe to incoming photo events from main process
    unsubscribeReceived = window.electronAPI.onWirelessPhotoReceived?.((photo) => {
        receivedPhotos.push(photo);
        updateDoneBtn();
        addReceivedThumbnail(photo);
    }) || (() => {});

    // Kick off the AP + HTTP server
    let startResult;
    try {
        startResult = await window.electronAPI.startWirelessImport();
    } catch (err) {
        startResult = { success: false, error: err.message };
    }

    if (!startResult?.success) {
        // The fallback tips below are Windows / Wi-Fi Direct specific.
        const airdropFailed = onMac || startResult?.mode === 'airdrop';
        body.innerHTML = `
            <div class="text-center py-6">
                <p class="text-sm font-semibold text-red-600 mb-2">${airdropFailed ? 'Could not start AirDrop import' : 'Could not start wireless connection'}</p>
                <p class="text-sm text-gray-600 mb-4">${escapeHtml(startResult?.error || 'Unknown error')}</p>
                ${airdropFailed ? '' : `
                <div class="text-left text-sm text-gray-600 bg-gray-50 rounded-lg p-3" style="max-width:400px;margin:0 auto;">
                    <p class="font-medium text-gray-700 mb-1">Try one of these instead:</p>
                    <ul style="list-style:disc;padding-left:1.25rem;line-height:2;">
                        <li>Use a USB cable and tap <strong>Import from Phone</strong></li>
                        <li>Enable hotspot on your phone, connect this PC to it, then retry</li>
                        <li>If Windows Mobile Hotspot is on, turn it off and retry</li>
                    </ul>
                </div>`}
            </div>
        `;
        doneBtn.style.display = 'none';
        return;
    }

    const airdropMode = startResult.mode === 'airdrop';
    const { ssid, password, uploadUrl, wifiQr, urlQr } = startResult;
    const receivedHtml = `
        <div style="border-top:1px solid #f3f4f6;padding-top:0.75rem;">
            <p id="wireless-received-badge" class="text-sm text-gray-500 mb-2">Waiting for photos&hellip;</p>
            <div id="wireless-received-grid" class="flex flex-wrap gap-2"></div>
        </div>
    `;

    body.innerHTML = airdropMode ? airdropInstructionsHtml(startResult.macName, {
        title: 'AirDrop photos to this Mac',
        shareStep: 'On your iPhone, select the photos and tap <strong>Share</strong>.',
        arrivalStep: `Photos appear below as they arrive${startResult.maxFiles ? ` (up to ${startResult.maxFiles} per import)` : ''}.`,
    }) + receivedHtml : `
        <div style="display:grid;grid-template-columns:1fr 1fr;gap:1.5rem;margin-bottom:1.25rem;">
            <div class="text-center">
                <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Step 1 &mdash; Join Wi-Fi</p>
                <img src="${wifiQr}" alt="Wi-Fi QR code" style="width:190px;height:190px;border-radius:0.5rem;border:1px solid #e5e7eb;">
                <p class="text-xs text-gray-700 mt-2"><strong>Network:</strong> ${escapeHtml(ssid)}</p>
                <div style="display:flex;align-items:center;justify-content:center;gap:0.4rem;margin-top:0.25rem;">
                    <span class="text-xs text-gray-700"><strong>Password:</strong> ${escapeHtml(password)}</span>
                    <button type="button" id="wireless-copy-pw" style="font-size:0.7rem;padding:2px 7px;border:1px solid #d1d5db;border-radius:4px;background:white;cursor:pointer;color:#6b7280;">Copy</button>
                </div>
            </div>
            <div class="text-center">
                <p class="text-xs font-semibold text-gray-500 uppercase tracking-wide mb-2">Step 2 &mdash; Open Upload Page</p>
                <div id="wireless-url-wait" style="width:190px;height:190px;border-radius:0.5rem;border:1px dashed #cbd5e1;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:8px;color:#94a3b8;font-size:.78rem;text-align:center;padding:12px;margin:0 auto;">
                    <span style="font-size:1.8rem;">&#128241;</span>
                    <span>Waiting for phone to join Wi&#8209;Fi&hellip;</span>
                </div>
                <img id="wireless-url-qr" src="" alt="Upload page QR code" style="display:none;width:190px;height:190px;border-radius:0.5rem;border:1px solid #e5e7eb;">
                <p id="wireless-url-caption" class="text-xs text-gray-400 mt-2" style="display:none;word-break:break-all;line-height:1.4;">${escapeHtml(uploadUrl)}</p>
            </div>
        </div>
        ${receivedHtml}
    `;

    refreshReceivedGrid();

    // Two-stage QR: reveal the upload-page QR once the phone joins the Wi-Fi
    // (detected via ARP), or after a short fallback timeout so it always appears.
    let wqr2Revealed = false;
    const revealUploadQr = (connected) => {
        if (wqr2Revealed || stopped) return;
        wqr2Revealed = true;
        if (connPollTimer) { clearInterval(connPollTimer); connPollTimer = null; }
        if (qr2FallbackTimer) { clearTimeout(qr2FallbackTimer); qr2FallbackTimer = null; }
        const waitEl = modal.querySelector('#wireless-url-wait');
        const qrEl = modal.querySelector('#wireless-url-qr');
        const capEl = modal.querySelector('#wireless-url-caption');
        if (waitEl) waitEl.style.display = 'none';
        if (qrEl) { qrEl.src = urlQr; qrEl.style.display = ''; }
        if (capEl) capEl.style.display = '';
    };
    const pollConnection = async () => {
        try {
            const r = await window.electronAPI.checkWirelessClientConnected?.();
            if (r && r.connected) revealUploadQr(true);
        } catch (e) { /* ignore; fallback timer will reveal */ }
    };
    // AirDrop mode has no Wi-Fi network or upload page to wait for.
    if (!airdropMode && typeof window.electronAPI.checkWirelessClientConnected === 'function') {
        connPollTimer = setInterval(pollConnection, 2000);
        pollConnection();
    }
    if (!airdropMode) qr2FallbackTimer = setTimeout(() => revealUploadQr(false), 12000);

    modal.querySelector('#wireless-copy-pw')?.addEventListener('click', () => {
        navigator.clipboard?.writeText(password).then(() => {
            const btn = modal.querySelector('#wireless-copy-pw');
            if (btn) { btn.textContent = 'Copied!'; setTimeout(() => { if (btn) btn.textContent = 'Copy'; }, 2000); }
        }).catch(() => {});
    });

    doneBtn.addEventListener('click', async () => {
        if (receivedPhotos.length === 0) return;
        doneBtn.disabled = true;
        cancelBtn.disabled = true;
        doneBtn.textContent = 'Processing\u2026';

        await stopImport();

        const files = [];
        for (let i = 0; i < receivedPhotos.length; i++) {
            try {
                const photoData = await window.electronAPI.readImportedPhoto(receivedPhotos[i].localPath);
                const arr = bytesFromImportedPhotoData(photoData);
                if (photoData?.success && arr && arr.length > 0) {
                    const ext  = (photoData.name || '').split('.').pop()?.toLowerCase() || 'jpg';
                    const mimeMap = { jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', gif: 'image/gif' };
                    const mime = mimeMap[ext] || photoData.mimeType || 'image/jpeg';
                    files.push(new File([new Blob([arr], { type: mime })], photoData.name || `wireless_${i}.jpg`, { type: mime }));
                }
            } catch (err) {
                console.error('[wireless-modal] readImportedPhoto error:', err);
            }
        }

        setTimeout(async () => {
            modal.remove();
            if (files.length > 0 && onImportComplete) {
                try {
                    await onImportComplete(files);
                } catch (err) {
                    showNotification(err?.message || 'Failed to attach imported photos.', true);
                }
                showNotification(`${files.length} photo${files.length !== 1 ? 's' : ''} imported wirelessly.`);
            } else {
                showNotification('No photos were received.', true);
            }
        }, 200);
    });
}

function openProjectDailyLogEntryModal(logId) {
    if (!currentProject) { showNotification('Project data unavailable.', true); return; }

    // Only Active Abatement stage requires negative pressure readings
    const STAGES_REQUIRING_PRESSURE = [STAGE_ACTIVE_ABATEMENT];

    const containmentsRequiringPressure = (currentProject.containments || []).filter(c => {
        const stage = normalizeStage(c.stage);
        return STAGES_REQUIRING_PRESSURE.includes(stage) && !c.regulatedArea;
    });

    const negativePressureHtml = buildNegativePressureHtml(containmentsRequiringPressure);

    closeAllModals();
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 600px;">
            <h3>Add Log Entry</h3>
            <form id="daily-log-entry-form" class="space-y-4">
                <p class="text-sm text-gray-600" style="margin-top:0;">Project: ${escapeHtml(currentProject.projectNumber || 'Oversight Project')}</p>
                <div>
                    <label for="daily-log-entry-hour" class="block text-sm font-medium text-gray-700 mb-1">Hour</label>
                    <input type="time" id="daily-log-entry-hour" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" required>
                </div>
                ${negativePressureHtml}
                <div>
                    <label for="daily-log-entry-notes" class="block text-sm font-medium text-gray-700 mb-1">Entry Description</label>
                    <textarea id="daily-log-entry-notes" rows="3" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" required></textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Photos (max 5)</label>
                    <div class="flex gap-2 items-center flex-wrap">
                        <input type="file" id="daily-log-entry-photos" accept="image/*,.heic,.heif" multiple class="text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100" style="flex:1;min-width:0;">
                        <button type="button" id="daily-log-entry-import-photos" class="btn btn-secondary" style="white-space:nowrap;padding:6px 12px;font-size:0.82rem;">&#128247; Import Photos</button>
                    </div>
                    <div id="daily-log-entry-photo-previews" class="mt-2 flex flex-wrap gap-2"></div>
                </div>
            </form>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary modal-cancel-btn" id="daily-log-entry-cancel">Cancel</button>
                <button type="submit" form="daily-log-entry-form" class="btn btn-primary modal-save-btn">Add Entry</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    
    // Track mouse down position to prevent closing when dragging from inside modal
    let mouseDownOnBackdrop = false;
    
    modal.addEventListener('mousedown', (e) => {
        mouseDownOnBackdrop = (e.target === modal);
    });
    
    modal.addEventListener('click', (event) => {
        if (event.target === modal && mouseDownOnBackdrop) {
            closeModal();
        }
        mouseDownOnBackdrop = false;
    });
    modal.querySelector('#daily-log-entry-cancel')?.addEventListener('click', closeModal);

    const MAX_PHOTOS = 5;
    let selectedPhotoFiles = [];

    const fileInput = modal.querySelector('#daily-log-entry-photos');
    const previewsEl = modal.querySelector('#daily-log-entry-photo-previews');
    const renderPhotoPreviews = bindLogPhotoPreviews(
        previewsEl,
        () => selectedPhotoFiles,
        (next) => { selectedPhotoFiles = next; }
    );

    fileInput.addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        const prepared = await preparePhotoFilesForUpload(files);
        selectedPhotoFiles = [...selectedPhotoFiles, ...prepared].slice(0, MAX_PHOTOS);
        fileInput.value = '';
        renderPhotoPreviews();
    });

    const logForEntry = (currentProject.dailyLogs || []).find(l => l.id === logId);
    const logDateForImport = logForEntry?.date || getTodayLocal();
    modal.querySelector('#daily-log-entry-import-photos')?.addEventListener('click', () => {
        openWirelessPhotoImportModal(async (importedFiles) => {
            const prepared = await preparePhotoFilesForUpload(importedFiles);
            selectedPhotoFiles = [...selectedPhotoFiles, ...prepared].slice(0, MAX_PHOTOS);
            renderPhotoPreviews();
        }, logDateForImport);
    });

    modal.querySelector('#daily-log-entry-form')?.addEventListener('submit', async (event) => {
        event.preventDefault();
        const hourValue = modal.querySelector('#daily-log-entry-hour').value;
        const notesValue = modal.querySelector('#daily-log-entry-notes').value.trim();
        if (!hourValue) { showNotification('Specify the hour of the log entry.', true); return; }
        if (!notesValue) { showNotification('Enter a description for the log entry.', true); return; }

        // Collect negative pressure readings
        const pressureInputs = modal.querySelectorAll('.negative-pressure-input');
        const negativePressureReadings = [];
        for (const input of pressureInputs) {
            const inputValue = input.value.trim();
            if (inputValue) {
                const value = parseFloat(inputValue);
                if (isNaN(value)) { showNotification(`Enter a valid negative pressure reading for ${input.dataset.containmentName}.`, true); return; }
                if (value > 0) { showNotification(`Negative pressure must be 0 or below for ${input.dataset.containmentName}.`, true); return; }
                negativePressureReadings.push({
                    containmentId: input.dataset.containmentId,
                    containmentName: input.dataset.containmentName,
                    pressure: value
                });
            }
        }

        const photos = [];
        for (const file of selectedPhotoFiles) {
            try {
                const photoId = generateId();
                const fileId = await savePhotoToProject(currentProject.id, photoId, file);
                if (fileId) {
                    photos.push({ id: photoId, fileId });
                } else {
                    const base64 = await compressImageToBase64(file);
                    photos.push({ id: photoId, base64 });
                }
            } catch (err) {
                showNotification(`Failed to process image: ${file.name}`, true);
                return;
            }
        }

        const entry = {
            id: generateId(),
            hour: hourValue,
            description: notesValue,
            negativePressure: negativePressureReadings.length > 0 ? negativePressureReadings : undefined,
            photos: photos.length > 0 ? photos : undefined,
            createdAt: Date.now()
        };

        currentProject.dailyLogs = (currentProject.dailyLogs || []).map(log => {
            if (log.id === logId) {
                const entries = Array.isArray(log.entries) ? [...log.entries] : [];
                entries.push(entry);
                return { ...log, entries };
            }
            return log;
        });

        saveCurrentProject();
        showNotification('Log entry added.');
        closeModal();
        renderDailyLogView(currentProject);
    });
}

function openProjectDailyLogEntryEditModal(logId, entryId) {
    if (!currentProject) { showNotification('Project data unavailable.', true); return; }
    const log = (currentProject.dailyLogs || []).find(l => l.id === logId);
    const entry = (log?.entries || []).find(e => e.id === entryId);
    if (!log || !entry) { showNotification('Entry not found.', true); return; }

    const STAGES_REQUIRING_PRESSURE = [STAGE_ACTIVE_ABATEMENT];
    const containmentsRequiringPressure = (currentProject.containments || []).filter(c => {
        const stage = normalizeStage(c.stage);
        return STAGES_REQUIRING_PRESSURE.includes(stage) && !c.regulatedArea;
    });

    const readingsById = {};
    (entry.negativePressure || []).forEach(np => {
        if (np.containmentId) readingsById[np.containmentId] = np.pressure;
    });
    const negativePressureHtml = buildNegativePressureHtml(containmentsRequiringPressure, readingsById);

    closeAllModals();
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width: 600px;">
            <h3>Edit Log Entry</h3>
            <form id="daily-log-entry-edit-form" class="space-y-4">
                <p class="text-sm text-gray-600" style="margin-top:0;">Project: ${escapeHtml(currentProject.projectNumber || 'Oversight Project')}</p>
                <div>
                    <label for="daily-log-entry-edit-hour" class="block text-sm font-medium text-gray-700 mb-1">Hour</label>
                    <input type="time" id="daily-log-entry-edit-hour" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" value="${escapeHtml(entry.hour || '')}" required>
                </div>
                ${negativePressureHtml}
                <div>
                    <label for="daily-log-entry-edit-notes" class="block text-sm font-medium text-gray-700 mb-1">Entry Description</label>
                    <textarea id="daily-log-entry-edit-notes" rows="3" class="w-full border border-gray-300 rounded-lg p-2 focus:ring-2 focus:ring-indigo-500" required>${escapeHtml(entry.description || entry.notes || '')}</textarea>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Photos (max 5)</label>
                    <div class="flex gap-2 items-center flex-wrap">
                        <input type="file" id="daily-log-entry-edit-photos" accept="image/*,.heic,.heif" multiple class="text-sm text-gray-500 file:mr-4 file:py-2 file:px-4 file:rounded file:border-0 file:text-sm file:font-medium file:bg-indigo-50 file:text-indigo-700 hover:file:bg-indigo-100" style="flex:1;min-width:0;">
                        <button type="button" id="daily-log-entry-edit-import-photos" class="btn btn-secondary" style="white-space:nowrap;padding:6px 12px;font-size:0.82rem;">&#128247; Import Photos</button>
                    </div>
                    <div id="daily-log-entry-edit-photo-previews" class="mt-2 flex flex-wrap gap-2"></div>
                </div>
            </form>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary modal-cancel-btn" id="daily-log-entry-edit-cancel">Cancel</button>
                <button type="submit" form="daily-log-entry-edit-form" class="btn btn-primary modal-save-btn">Save Changes</button>
            </div>
        </div>
    `;

    document.body.appendChild(modal);

    const closeModal = () => modal.remove();
    let mouseDownOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => { mouseDownOnBackdrop = (e.target === modal); });
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) closeModal();
        mouseDownOnBackdrop = false;
    });
    modal.querySelector('#daily-log-entry-edit-cancel')?.addEventListener('click', closeModal);

    const MAX_PHOTOS = 5;
    let existingPhotos = [...(entry.photos || [])];
    let newPhotoFiles = [];

    const previewsEl = modal.querySelector('#daily-log-entry-edit-photo-previews');

    const renderEditPhotoPreviews = async () => {
        const items = [];
        for (let i = 0; i < existingPhotos.length; i++) {
            const p = existingPhotos[i];
            const src = await readPhotoAsObjectUrl(p, currentProject.id);
            items.push(`<div class="relative inline-block">
                <img src="${src || SAFE_IMAGE_FALLBACK}" class="log-photo-preview" alt="Photo">
                <button type="button" class="remove-existing-photo absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full text-xs leading-none hover:bg-red-600" data-index="${i}">&times;</button>
            </div>`);
        }
        newPhotoFiles.forEach((f, i) => {
            items.push(`<div class="relative inline-block">
                <img src="${URL.createObjectURL(f)}" class="log-photo-preview" alt="Preview">
                <button type="button" class="remove-new-photo absolute -top-1 -right-1 w-5 h-5 bg-red-500 text-white rounded-full text-xs leading-none hover:bg-red-600" data-index="${i}">&times;</button>
            </div>`);
        });
        previewsEl.innerHTML = items.join('');
        previewsEl.querySelectorAll('.remove-existing-photo').forEach(btn => {
            btn.addEventListener('click', () => {
                existingPhotos.splice(parseInt(btn.dataset.index, 10), 1);
                renderEditPhotoPreviews();
            });
        });
        previewsEl.querySelectorAll('.remove-new-photo').forEach(btn => {
            btn.addEventListener('click', () => {
                newPhotoFiles.splice(parseInt(btn.dataset.index, 10), 1);
                renderEditPhotoPreviews();
            });
        });
    };

    modal.querySelector('#daily-log-entry-edit-photos').addEventListener('change', async (e) => {
        const files = Array.from(e.target.files || []);
        if (files.length === 0) return;
        const total = existingPhotos.length + newPhotoFiles.length;
        const remaining = Math.max(0, MAX_PHOTOS - total);
        const prepared = await preparePhotoFilesForUpload(files.slice(0, remaining));
        newPhotoFiles = [...newPhotoFiles, ...prepared].slice(0, MAX_PHOTOS - existingPhotos.length);
        e.target.value = '';
        renderEditPhotoPreviews();
    });

    const editLogDateForImport = log?.date || getTodayLocal();
    modal.querySelector('#daily-log-entry-edit-import-photos')?.addEventListener('click', () => {
        openWirelessPhotoImportModal(async (importedFiles) => {
            const remaining = Math.max(0, MAX_PHOTOS - existingPhotos.length - newPhotoFiles.length);
            const prepared = await preparePhotoFilesForUpload(importedFiles.slice(0, remaining));
            newPhotoFiles = [...newPhotoFiles, ...prepared].slice(0, MAX_PHOTOS - existingPhotos.length);
            renderEditPhotoPreviews();
        }, editLogDateForImport);
    });

    renderEditPhotoPreviews();

    modal.querySelector('#daily-log-entry-edit-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const hourValue = modal.querySelector('#daily-log-entry-edit-hour').value;
        const notesValue = modal.querySelector('#daily-log-entry-edit-notes').value.trim();
        if (!hourValue) { showNotification('Specify the hour of the log entry.', true); return; }
        if (!notesValue) { showNotification('Enter a description for the log entry.', true); return; }

        const pressureInputs = modal.querySelectorAll('.negative-pressure-input');
        const negativePressureReadings = [];
        for (const input of pressureInputs) {
            const inputValue = input.value.trim();
            if (inputValue) {
                const value = parseFloat(inputValue);
                if (isNaN(value)) { showNotification(`Enter a valid negative pressure reading for ${input.dataset.containmentName}.`, true); return; }
                if (value > 0) { showNotification(`Negative pressure must be 0 or below for ${input.dataset.containmentName}.`, true); return; }
                negativePressureReadings.push({
                    containmentId: input.dataset.containmentId,
                    containmentName: input.dataset.containmentName,
                    pressure: value
                });
            }
        }

        const photos = [...existingPhotos];
        for (const file of newPhotoFiles) {
            try {
                const photoId = generateId();
                const fileId = await savePhotoToProject(currentProject.id, photoId, file);
                if (fileId) {
                    photos.push({ id: photoId, fileId });
                } else {
                    const base64 = await compressImageToBase64(file);
                    photos.push({ id: photoId, base64 });
                }
            } catch (err) {
                showNotification(`Failed to process image: ${file.name}`, true);
                return;
            }
        }

        const updatedEntry = {
            ...entry,
            hour: hourValue,
            description: notesValue,
            negativePressure: negativePressureReadings.length > 0 ? negativePressureReadings : undefined,
            photos: photos.length > 0 ? photos : undefined
        };

        currentProject.dailyLogs = (currentProject.dailyLogs || []).map(l => {
            if (l.id === logId) {
                return {
                    ...l,
                    entries: (l.entries || []).map(ent => ent.id === entryId ? updatedEntry : ent)
                };
            }
            return l;
        });

        saveCurrentProject();
        showNotification('Entry updated.');
        closeModal();
        renderDailyLogView(currentProject);
    });
}

function renderDailyLogView(project) {
    _shellRefresh();
    const dailyLogView = document.getElementById('daily-log-view');
    if (!dailyLogView) return;

    const dailyLogs = [...(project.dailyLogs || [])].sort((a, b) => {
        const dateCompare = (b.date || '').localeCompare(a.date || '');
        if (dateCompare !== 0) return dateCompare;
        return (b.createdAt || 0) - (a.createdAt || 0);
    });

    const logsHtml = dailyLogs.length
        ? dailyLogs.map(log => {
            const workersList = (log.workers || []).map(w => `${w.name || 'Worker'}${w.certificationType ? ` (${w.certificationType})` : ''}`).join(', ') || 'No workers listed';
            const logActiveNames = getActiveContainmentNamesForLog(currentProject, log);
            const workLocation = logActiveNames.length > 0
                ? logActiveNames.map(n => getContainmentDisplayName(n)).join(', ')
                : 'N/A';
            const entriesHtml = (log.entries || []).length
                ? log.entries.map(entry => `
                    <div class="bg-white border border-gray-100 rounded-lg p-4 mt-2">
                        <div class="flex items-center justify-between gap-2 mb-1">
                            <span class="inline-flex items-center px-2 py-0.5 rounded bg-indigo-100 text-indigo-700 text-xs font-medium">${entry.hour || '--:--'}</span>
                            <button type="button" class="edit-log-entry-btn text-xs text-indigo-600 hover:text-indigo-800" data-log-id="${log.id}" data-entry-id="${entry.id}">Edit</button>
                        </div>
                        <p class="text-sm text-gray-700 whitespace-pre-wrap">${escapeHtml(entry.description || entry.notes || '')}</p>
                        ${entry.negativePressure && entry.negativePressure.length > 0 ? `
                            <div class="mt-2 text-xs text-blue-700">
                                ${entry.negativePressure.map(np => `<span class="mr-3">${escapeHtml(getContainmentDisplayName(np.containmentName))}: ${np.pressure} inWC</span>`).join('')}
                            </div>
                        ` : ''}
                        ${entry.photos && entry.photos.length > 0 ? `
                            <div class="mt-2">
                                <button type="button" class="toggle-photos-btn text-xs text-indigo-600 hover:text-indigo-800">Show Photos</button>
                                <div class="entry-photos-container hidden mt-2 flex gap-2 flex-wrap">
                                    ${entry.photos.map(p => p.fileId
                                        ? `<img data-project-id="${escapeHtml(currentProject.id)}" data-file-id="${escapeHtml(p.fileId)}" src="${SAFE_IMAGE_FALLBACK}" alt="Photo" class="rounded border border-gray-200 disk-photo" style="max-width:3.5in;max-height:3.5in;width:auto;height:auto;object-fit:contain">`
                                        : `<img src="${safeImageSrc(p.base64)}" alt="Photo" class="rounded border border-gray-200" style="max-width:3.5in;max-height:3.5in;width:auto;height:auto;object-fit:contain">`
                                    ).join('')}
                                </div>
                            </div>
                        ` : ''}
                    </div>
                `).join('')
                : '<p class="text-sm text-gray-400 mt-3 italic">No log entries yet. Click "Add Entry" to add one.</p>';
            const entryCount = (log.entries || []).length;
            return `
                <div class="list-item-card hover-reveal-card">
                    <div class="flex items-start justify-between gap-4">
                        <div class="flex-1 min-w-0">
                            <div class="flex items-center gap-3 mb-2">
                                <h4 class="font-semibold text-lg text-gray-900">${formatDateText(log.date)}</h4>
                                <span class="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-green-100 text-green-700">${entryCount} ${entryCount === 1 ? 'entry' : 'entries'}</span>
                            </div>
                            <div class="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-sm">
                                <div>
                                    <span class="text-gray-400">Inspector:</span>
                                    <span class="text-gray-700">${escapeHtml(log.inspectorName || 'N/A')}</span>
                                </div>
                                <div>
                                    <span class="text-gray-400">Workers Onsite:</span>
                                    <span class="text-gray-700">${log.workersTotal ?? (log.workers?.length || 0)}</span>
                                </div>
                                <div class="sm:col-span-2">
                                    <span class="text-gray-400">Work Location:</span>
                                    <span class="text-gray-700">${escapeHtml(workLocation)}</span>
                                </div>
                                <div class="sm:col-span-2">
                                    <span class="text-gray-400">Workers:</span>
                                    <span class="text-gray-600">${escapeHtml(workersList)}</span>
                                </div>
                            </div>
                        </div>
                        <div class="action-buttons flex gap-2 flex-shrink-0">
                            <button type="button" class="print-daily-log-btn btn btn-primary btn-sm" data-log-id="${log.id}">
                                <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M17 17h2a2 2 0 002-2v-4a2 2 0 00-2-2H5a2 2 0 00-2 2v4a2 2 0 002 2h2m2 4h6a2 2 0 002-2v-4a2 2 0 00-2-2H9a2 2 0 00-2 2v4a2 2 0 002 2zm8-12V5a2 2 0 00-2-2H9a2 2 0 00-2 2v4h10z"/></svg>
                                Print
                            </button>
                            <button type="button" class="add-log-entry-btn btn btn-secondary btn-sm" data-log-id="${log.id}">Add Entry</button>
                            <button type="button" class="delete-daily-log-btn btn btn-danger btn-sm" data-log-id="${log.id}">Delete</button>
                        </div>
                    </div>
                    <div class="border-t border-gray-100 mt-4 pt-3">
                        <button type="button" class="toggle-entries-btn flex items-center gap-2 text-sm font-medium text-gray-600 hover:text-indigo-600 transition-colors" data-log-id="${log.id}">
                            <svg class="toggle-icon w-4 h-4 transition-transform" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                                <path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M9 5l7 7-7 7"></path>
                            </svg>
                            <span>View Log Entries</span>
                        </button>
                        <div class="log-entries-content hidden mt-3 pl-6 border-l-2 border-indigo-100">
                            ${entriesHtml}
                        </div>
                    </div>
                </div>
            `;
        }).join('')
        : '<div class="text-center py-8 text-gray-500"><p>No daily logs have been created for this project yet.</p><p class="text-sm mt-1">Click "Create Daily Log" to add your first log.</p></div>';

    dailyLogView.innerHTML = `
        <div class="card rounded-2xl">
            <div class="section-header flex justify-between items-center" style="background: transparent;">
                <div>
                    <h2 class="text-2xl font-semibold text-gray-900">Daily Logs</h2>
                    <p class="text-sm text-gray-600 mt-1">Project logs for ${escapeHtml(project.projectNumber || 'this project')}</p>
                </div>
                <div class="flex gap-2">
                    <button class="btn btn-secondary btn-sm" id="daily-log-back-btn">← Back to Project</button>
                    <button class="btn btn-primary btn-sm" id="daily-log-create-btn">
                        <svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2" d="M12 6v6m0 0v6m0-6h6m-6 0H6"/></svg>
                        Create Daily Log
                    </button>
                </div>
            </div>
            <div class="section-content">
                <div class="flex items-center justify-between mb-4">
                    <h3 class="font-semibold text-gray-900">${dailyLogs.length > 0 ? `Logs (${dailyLogs.length})` : 'Logs'}</h3>
                </div>
                <div id="daily-log-list" class="space-y-3">${logsHtml}</div>
            </div>
        </div>
    `;

    // Wire up buttons
    dailyLogView.querySelector('#daily-log-back-btn')?.addEventListener('click', () => navigateToSubview(null));
    dailyLogView.querySelector('#daily-log-create-btn')?.addEventListener('click', () => openProjectDailyLogModal());

    dailyLogView.querySelectorAll('.add-log-entry-btn').forEach(button => {
        button.addEventListener('click', () => {
            const logId = button.dataset.logId;
            if (logId) openProjectDailyLogEntryModal(logId);
        });
    });

    // Use a single delegated handler; remove any previous one to avoid duplicate modals when renderDailyLogView is called again
    if (dailyLogView._dailyLogClickHandler) {
        dailyLogView.removeEventListener('click', dailyLogView._dailyLogClickHandler);
    }
    dailyLogView._dailyLogClickHandler = (e) => {
        const editBtn = e.target.closest('.edit-log-entry-btn');
        if (editBtn) {
            const logId = editBtn.dataset.logId;
            const entryId = editBtn.dataset.entryId;
            if (logId && entryId) openProjectDailyLogEntryEditModal(logId, entryId);
            return;
        }
        const togglePhotosBtn = e.target.closest('.toggle-photos-btn');
        if (togglePhotosBtn) {
            const container = togglePhotosBtn.nextElementSibling;
            if (container && container.classList.contains('entry-photos-container')) {
                const isHidden = container.classList.contains('hidden');
                container.classList.toggle('hidden', !isHidden);
                togglePhotosBtn.textContent = isHidden ? 'Hide Photos' : 'Show Photos';
                if (isHidden) loadDiskPhotosInContainer(container);
            }
        }
    };
    dailyLogView.addEventListener('click', dailyLogView._dailyLogClickHandler);

    dailyLogView.querySelectorAll('.print-daily-log-btn').forEach(button => {
        button.addEventListener('click', () => {
            const logId = button.dataset.logId;
            if (!logId || !currentProject) return;
            const log = dailyLogs.find(l => l.id === logId);
            if (!log) { showNotification('Daily log not found.', true); return; }
            printDailyLog(currentProject, log);
        });
    });

    dailyLogView.querySelectorAll('.delete-daily-log-btn').forEach(button => {
        button.addEventListener('click', () => {
            const logId = button.dataset.logId;
            if (!logId) return;
            if (!confirm('Delete this daily log? This action cannot be undone.')) return;
            currentProject.dailyLogs = (currentProject.dailyLogs || []).filter(log => log.id !== logId);
            saveCurrentProject();
            showNotification('Daily log deleted.');
            renderDailyLogView(currentProject);
        });
    });

    // Toggle log entries visibility
    dailyLogView.querySelectorAll('.toggle-entries-btn').forEach(button => {
        button.addEventListener('click', () => {
            const card = button.closest('.list-item-card');
            const content = card.querySelector('.log-entries-content');
            const icon = button.querySelector('.toggle-icon');
            if (content.classList.contains('hidden')) {
                content.classList.remove('hidden');
                icon.style.transform = 'rotate(90deg)';
            } else {
                content.classList.add('hidden');
                icon.style.transform = 'rotate(0deg)';
            }
        });
    });
}

// ============================================
// SIGNATURE (image module kept but not used - ensures docs generate without corruption)
// ============================================

/**
 * Get the inspector's signature base64 string from their profile, if available.
 * @param {string} inspectorName - Optional inspector name. If provided, looks up that inspector's signature.
 * @returns {string} base64 data URL or empty string
 */
function getInspectorSignatureBase64(inspectorName = null) {
    // If inspector name is provided, look it up in the registry
    if (inspectorName && typeof getInspectorSignatureByName === 'function') {
        return getInspectorSignatureByName(inspectorName);
    }
    
    // Otherwise, use current inspector's profile
    if (typeof getInspectorProfile === 'function') {
        const profile = getInspectorProfile();
        return profile.signatureBase64 || '';
    }
    return '';
}

// ============================================
// AIR SAMPLE PRINT (CHAIN OF CUSTODY)
// ============================================

function openPrintAirSamplesModal() {
    if (!currentProject || !currentProject.airSamples || currentProject.airSamples.length === 0) {
        showNotification('No air samples to print.', true);
        return;
    }

    const airSamples = currentProject.airSamples;
    const primaryInspector = airSamples[0] || {};
    const inspectorName = primaryInspector.inspectorName || (typeof getInspectorProfile === 'function' ? getInspectorProfile().name : '') || '';
    const inspectorEmail = (typeof getInspectorProfile === 'function' ? getInspectorProfile().email : '') || '';

    const sampleCheckboxesHtml = airSamples.map(sample => {
        const timeEl = calculateTimeElapsed(sample.startTime, sample.stopTime);
        return buildModalSelectionOption(
            `print-air-sample-${sample.id}`,
            'print-sample-checkbox',
            sample.id,
            true,
            escapeHtml(sample.sampleId || sample.id || 'No ID'),
            `${sample.type || 'Unknown'} · ${sample.startTime || '--:--'} - ${sample.stopTime || '--:--'}${timeEl !== null ? ` (${timeEl} min)` : ''}`
        );
    }).join('');

    const modal = createModal('Print Air Sample Request', `
        <p class="text-sm text-gray-600 mb-4">Select samples and complete the form to generate the lab submission.</p>
        <div class="space-y-4">
            <div>
                <div class="flex items-center justify-between mb-2">
                    <label class="block text-sm font-medium text-gray-700">Select Samples to Print</label>
                    <div class="flex gap-2">
                        <button type="button" id="print-air-select-all" class="text-xs font-medium" style="color:#4f46e5;">Select All</button>
                        <span class="text-gray-300">|</span>
                        <button type="button" id="print-air-select-none" class="text-xs font-medium" style="color:#4f46e5;">Select None</button>
                    </div>
                </div>
                <div id="print-air-samples-list" class="modal-selection-box max-h-48 overflow-y-auto">
                    ${sampleCheckboxesHtml}
                </div>
                <p id="print-air-sample-count" class="text-xs text-gray-500 mt-2"><strong>${airSamples.length}</strong> sample${airSamples.length > 1 ? 's' : ''} selected</p>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Collected By</label>
                    <input type="text" id="print-air-inspector" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorName)}">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Bill 2 / Lab Account Number</label>
                    <input type="text" id="print-air-lab-number" class="w-full p-2.5 border rounded-lg" placeholder="e.g., LAB-001">
                </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Send Results To (Email)</label>
                    <input type="email" id="print-air-email" class="w-full p-2.5 border rounded-lg" value="${escapeHtml(inspectorEmail)}" placeholder="email@example.com">
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Laboratory</label>
                    <input type="text" id="print-air-lab" class="w-full p-2.5 border rounded-lg" placeholder="e.g., FACS, EMSL">
                </div>
            </div>

            <div class="grid grid-cols-2 gap-4">
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Type of Analysis</label>
                    <select id="print-air-analysis" class="w-full p-2.5 border rounded-lg bg-white"></select>
                </div>
                <div>
                    <label class="block text-sm font-medium text-gray-700 mb-1">Turn Around Time</label>
                    <input type="text" id="print-air-turnaround" class="w-full p-2.5 border rounded-lg" placeholder="e.g., 24-Hour, 5-Day">
                </div>
            </div>

            <div>
                <label class="block text-sm font-medium text-gray-700 mb-1">Special Instructions</label>
                <textarea id="print-air-instructions" rows="2" class="w-full p-2.5 border rounded-lg" placeholder="Optional special instructions for the lab..."></textarea>
            </div>
        </div>
    `, async () => {
        // Get selected sample IDs
        const selectedSampleIds = Array.from(document.querySelectorAll('.print-sample-checkbox:checked')).map(cb => cb.value);
        if (selectedSampleIds.length === 0) {
            showNotification('Please select at least one sample to print.', true);
            return false;
        }

        const selectedSamples = airSamples.filter(s => selectedSampleIds.includes(s.id));
        const hasLead = selectedSamples.some(s => getAirSampleHazardType(s) === 'lead');
        const hasNonLead = selectedSamples.some(s => getAirSampleHazardType(s) !== 'lead');
        if (hasLead && hasNonLead) {
            showNotification('Print Pb air samples separately from Asb air samples.', true);
            return false;
        }

        const formData = {
            inspectorName: document.getElementById('print-air-inspector').value.trim(),
            inspectorEmail: document.getElementById('print-air-email').value.trim(),
            labNumber: document.getElementById('print-air-lab-number').value.trim(),
            lab: document.getElementById('print-air-lab').value.trim(),
            analysisType: document.getElementById('print-air-analysis').value,
            turnAroundTime: document.getElementById('print-air-turnaround').value.trim(),
            specialInstructions: document.getElementById('print-air-instructions').value.trim()
        };

        await printAirSampleForm(currentProject, selectedSamples, formData);
    });

    const updateAirAnalysisOptions = () => {
        const analysisEl = document.getElementById('print-air-analysis');
        if (!analysisEl) return;
        const selectedIds = Array.from(document.querySelectorAll('.print-sample-checkbox:checked')).map(cb => cb.value);
        const selected = airSamples.filter(s => selectedIds.includes(s.id));
        const useLead = selected.length > 0 && selected.every(s => getAirSampleHazardType(s) === 'lead');
        const prev = analysisEl.value;
        if (useLead) {
            analysisEl.innerHTML = buildLeadAnalysisOptionsHtml(prev && LEAD_ANALYSIS_OPTIONS.includes(prev) ? prev : LEAD_ANALYSIS_OPTIONS[0]);
        } else {
            analysisEl.innerHTML = `
                <option value="PCM: NIOSH 7400"${prev === 'PCM: NIOSH 7400' ? ' selected' : ''}>PCM: NIOSH 7400</option>
                <option value="TEM: NIOSH 7402"${prev === 'TEM: NIOSH 7402' ? ' selected' : ''}>TEM: NIOSH 7402</option>`;
        }
    };

    // Wire up select all/none
    setTimeout(() => {
        const sampleCheckboxes = document.querySelectorAll('.print-sample-checkbox');
        const sampleCountEl = document.getElementById('print-air-sample-count');
        const selectAllBtn = document.getElementById('print-air-select-all');
        const selectNoneBtn = document.getElementById('print-air-select-none');

        const updateSampleCount = () => {
            const checkedCount = document.querySelectorAll('.print-sample-checkbox:checked').length;
            if (sampleCountEl) sampleCountEl.innerHTML = `<strong>${checkedCount}</strong> sample${checkedCount !== 1 ? 's' : ''} selected`;
            updateAirAnalysisOptions();
        };

        sampleCheckboxes.forEach(cb => cb.addEventListener('change', updateSampleCount));
        selectAllBtn?.addEventListener('click', () => { sampleCheckboxes.forEach(cb => cb.checked = true); updateSampleCount(); });
        selectNoneBtn?.addEventListener('click', () => { sampleCheckboxes.forEach(cb => cb.checked = false); updateSampleCount(); });
        updateAirAnalysisOptions();
    }, 50);
}

async function printAirSampleForm(project, airSamples, formData = {}) {
    try {
        let DocxtemplaterClass = window.Docxtemplater || (typeof Docxtemplater !== 'undefined' ? Docxtemplater : null);
        let PizZipClass = window.PizZip || (typeof PizZip !== 'undefined' ? PizZip : null);

        if (!DocxtemplaterClass || !PizZipClass) {
            showNotification('Document generation library is not loaded. Please refresh the page.', true);
            return;
        }

        const formatDate = (dateString) => {
            if (!dateString) return '';
            let date;
            if (typeof dateString === 'number') {
                date = new Date(dateString);
            } else {
                date = new Date(dateString + (dateString.includes('T') ? '' : 'T00:00:00'));
            }
            if (isNaN(date.getTime())) return '';
            return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
        };

        const cleanValue = (val) => (val !== null && val !== undefined) ? String(val) : '';

        // Determine date range from samples
        const sampleDates = airSamples.map(s => s.date).filter(Boolean);
        const uniqueDates = [...new Set(sampleDates)].sort();
        const datesCollected = uniqueDates.length > 1
            ? `${formatDate(uniqueDates[0])} - ${formatDate(uniqueDates[uniqueDates.length - 1])}`
            : (uniqueDates.length === 1 ? formatDate(uniqueDates[0]) : '');

        // Build samples array for the template
        const getSampleLocationDisplay = (s) => {
            const cName = s.containmentName || (s.containmentId ? (project.containments || []).find(c => c.id === s.containmentId)?.name : null) || '';
            const loc = (s.location || '').trim();
            const displayName = cName ? getContainmentDisplayName(cName) : '';
            if (displayName && loc) return `${displayName} | ${loc}`;
            if (displayName) return displayName;
            if (loc) return loc;
            return s.type || '';
        };
        const samplesData = airSamples.map(sample => {
            const startTimeVal = cleanValue(sample.startTime);
            const stopTimeVal = cleanValue(sample.stopTime);
            const startFlowVal = cleanValue(sample.startFlowRate);
            const stopFlowVal = cleanValue(sample.stopFlowRate);

            let timeElapsed = null;
            let averageFlow = null;
            if (startTimeVal && stopTimeVal) timeElapsed = calculateTimeElapsed(startTimeVal, stopTimeVal);
            if (startFlowVal && stopFlowVal) averageFlow = (parseFloat(startFlowVal) + parseFloat(stopFlowVal)) / 2;

            const sampleVolume = (averageFlow !== null && timeElapsed !== null && timeElapsed > 0)
                ? (averageFlow * timeElapsed).toFixed(2)
                : '';

            return {
                sampleID: sample.sampleId || sample.id || '',
                sampleDescription: sample.comments || getSampleLocationDisplay(sample) || '',
                sampleDate: formatDate(sample.date || getTodayLocal()),
                startTime: startTimeVal,
                stopTime: stopTimeVal,
                timeElapsed: timeElapsed !== null ? String(timeElapsed) : '',
                startFlow: startFlowVal,
                stopFlow: stopFlowVal,
                averageFlow: averageFlow !== null ? averageFlow.toFixed(2) : '',
                sampleVolume: sampleVolume
            };
        });

        // Signature handling - use the inspector name from form data
        const formInspectorName = formData.inspectorName || '';
        const signatureBase64 = getInspectorSignatureBase64(formInspectorName);

        const templateData = {
            date: formatDate(getTodayLocal()),
            projectNumber: project.projectNumber || '',
            inspectorName: formInspectorName,
            datesCollected: datesCollected,
            analysisType: formData.analysisType || 'PCM: NIOSH 7400',
            turnAroundTime: formData.turnAroundTime || '',
            siteName: project.siteName || '',
            spectialInstructions: formData.specialInstructions || '',
            inspectorEmail: formData.inspectorEmail || '',
            samples: samplesData,
            image: signatureBase64 || '',
            signature: signatureBase64 || '',
            ...buildChainOfCustodyTemplateData(formData)
        };

        showNotification('Loading Air Sample template...');
        const TEMPLATE_VERSION = '1.0';
        const templatePath = './templates/Air Sample Template.docx';
        const cacheBuster = `?v=${TEMPLATE_VERSION}&t=${Date.now()}`;
        const templateUrl = templatePath + cacheBuster;

        const response = await fetch(templateUrl, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } });
        if (!response.ok) throw new Error(`Failed to load template: ${response.statusText}`);

        const arrayBuffer = await response.arrayBuffer();
        const zip = new PizZipClass(arrayBuffer);
        repairDocxPlaceholderTags(zip);
        const docOptions = {
            paragraphLoop: true,
            linebreaks: true,
            delimiters: { start: '{', end: '}' }
        };
        let doc;
        try {
            const signatureImageModule = typeof createSignatureImageModule === 'function' ? createSignatureImageModule() : null;
            if (signatureImageModule) docOptions.modules = [signatureImageModule];
            doc = new DocxtemplaterClass(zip, docOptions);
            doc.render(templateData);
        } catch (renderErr) {
            if (docOptions.modules && docOptions.modules.length > 0) {
                docOptions.modules = [];
                const zip2 = new PizZipClass(arrayBuffer);
                repairDocxPlaceholderTags(zip2);
                doc = new DocxtemplaterClass(zip2, docOptions);
                doc.render({ ...templateData, image: '', signature: '' });
            } else {
                throw renderErr;
            }
        }

        const blob = doc.getZip().generate({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        });

        const fileName = `Air_Sample_Request_${project.projectNumber || 'Project'}_${formatDate(getTodayLocal()).replace(/\//g, '_')}.docx`;
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = fileName;
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
        window.URL.revokeObjectURL(url);

        showNotification('Air sample request document generated successfully.');
    } catch (error) {
        console.error('Error generating air sample document:', error);
        showNotification('Failed to generate document. Check the console for details.', true);
    }
}

// ============================================
// DAILY LOG DOCUMENT GENERATION
// ============================================

async function printDailyLog(project, dailyLog) {
    try {
        let DocxtemplaterClass = window.Docxtemplater || (typeof Docxtemplater !== 'undefined' ? Docxtemplater : null);
        let PizZipClass = window.PizZip || (typeof PizZip !== 'undefined' ? PizZip : null);

        if (!DocxtemplaterClass || !PizZipClass) {
            showNotification('Document generation library is not loaded. Please refresh the page.', true);
            return;
        }

        // Format date for display (MM/DD/YYYY)
        const formatDate = (dateString) => {
            if (!dateString) return '';
            const date = new Date(dateString + 'T00:00:00');
            if (isNaN(date.getTime())) return '';
            const month = String(date.getMonth() + 1).padStart(2, '0');
            const day = String(date.getDate()).padStart(2, '0');
            const year = date.getFullYear();
            return `${month}/${day}/${year}`;
        };

        // Format time from HH:MM to HHMM
        const formatTime = (timeString) => {
            if (!timeString) return '';
            const [hours, minutes] = timeString.split(':');
            return `${hours}${minutes}`;
        };

        // Get initials from name
        const getInitials = (name) => {
            if (!name) return '';
            const parts = name.trim().split(/\s+/);
            if (parts.length === 0) return '';
            if (parts.length === 1) return parts[0].charAt(0).toUpperCase();
            return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
        };

        const clientName = project.clientName || '';
        const clientContact = project.clientContactName || '';
        const clientPhone = project.clientPhone || '';
        const clientFax = '';
        const siteName = project.siteName || '';
        const contractor = project.contractor || '';
        const personnelCount = dailyLog.workersTotal || dailyLog.workers?.length || 0;
        const contractorPhone = project.contractorPhone || '';
        const contractorFax = '';
        const projectNumber = project.projectNumber || '';
        const inspectorName = dailyLog.inspectorName || '';
        const inspectorInitials = getInitials(inspectorName);

        // Work location: log snapshot merged with stage history for the log's
        // date, so stage changes made after the log was created still count.
        const activeContainmentNames = getActiveContainmentNamesForLog(project, dailyLog);
        const workLocation = activeContainmentNames.length > 0
            ? activeContainmentNames.map(n => getContainmentDisplayName(n)).join(', ')
            : 'No active containments';

        // Build log entries with photo numbers and photo log (2-column grid)
        const logEntries = [];
        const photoLogFlat = [];
        let photoCounter = 1;
        if (dailyLog.entries && dailyLog.entries.length > 0) {
            const sortedEntries = [...dailyLog.entries].sort((a, b) => (a.hour || '').localeCompare(b.hour || ''));
            for (const entry of sortedEntries) {
                const entryPhotoNums = [];
                for (const p of (entry.photos || [])) {
                    const base64 = typeof loadProjectPhotoDataUrlForDocx === 'function'
                        ? await loadProjectPhotoDataUrlForDocx(project.id, p)
                        : ((p.base64 || '').trim());
                    if (!base64) continue; // Skip empty photos
                    entryPhotoNums.push(photoCounter);
                    photoLogFlat.push({ number: photoCounter, photo: base64 });
                    photoCounter++;
                }
                logEntries.push({
                    time: formatTime(entry.hour),
                    description: entry.description || entry.notes || '',
                    photoNumber: entryPhotoNums.length === 0 ? '' : entryPhotoNums.length <= 2 ? entryPhotoNums.join(', ') : `${entryPhotoNums[0]}-${entryPhotoNums[entryPhotoNums.length - 1]}`
                });
            }
        }
        const photoLogRows = [];
        for (let i = 0; i < photoLogFlat.length; i += 2) {
            const col1 = photoLogFlat[i];
            const col2 = photoLogFlat[i + 1] || null;
            photoLogRows.push(col2 ? { col1, col2 } : { col1 }); // Omit col2 when empty - template can use {#col2} to skip empty cell
        }

        // Build samples array - air samples collected on that date
        const logDate = dailyLog.date;
        const airSamplesForDate = (project.airSamples || []).filter(s => s.date === logDate);
        const getSampleLocationDisplay = (s) => {
            const cName = s.containmentName || (s.containmentId ? (project.containments || []).find(c => c.id === s.containmentId)?.name : null) || '';
            const loc = (s.location || '').trim();
            const displayName = cName ? getContainmentDisplayName(cName) : '';
            if (displayName && loc) return `${displayName} | ${loc}`;
            if (displayName) return displayName;
            if (loc) return loc;
            return s.type || '';
        };
        const samples = airSamplesForDate.length > 0
            ? airSamplesForDate.map(s => ({
                sampleNumber: s.sampleId || '',
                sampleDescription: getSampleLocationDisplay(s),
                sampleType: s.type || '',
                start: s.startTime ? formatTime(s.startTime) : '-',
                stop: s.stopTime ? formatTime(s.stopTime) : '-'
            }))
            : [{ sampleNumber: '-', sampleType: '-', start: '-', stop: '-', sampleDescription: 'No Samples Taken' }];

        // Determine start/end times from air samples
        let startTime = '-';
        let endTime = '-';
        if (airSamplesForDate.length > 0) {
            const starts = airSamplesForDate.map(s => s.startTime).filter(Boolean).sort();
            const stops = airSamplesForDate.map(s => s.stopTime).filter(Boolean).sort();
            if (starts.length > 0) startTime = formatTime(starts[0]);
            if (stops.length > 0) endTime = formatTime(stops[stops.length - 1]);
        }

        const formattedDate = formatDate(dailyLog.date);

        // Aggregate negative pressure from all entries (most recent per containment wins)
        const pressureMap = new Map();
        const sortedEntriesForPressure = [...(dailyLog.entries || [])].sort((a, b) => (a.hour || '').localeCompare(b.hour || ''));
        sortedEntriesForPressure.forEach(entry => {
            (entry.negativePressure || []).forEach(np => {
                pressureMap.set(np.containmentId, { containmentName: np.containmentName || 'Unknown', pressure: np.pressure });
            });
        });
        const negativePressure = pressureMap.size > 0
            ? 'Negative pressure reading in the containments are as follow, ' +
                [...pressureMap.values()].map(np => `${getContainmentDisplayName(np.containmentName)} is at ${np.pressure} inWC`).join(', ') + '.'
            : '';

        // Signature handling - use the inspector who created this daily log
        const signatureBase64 = getInspectorSignatureBase64(inspectorName);

        const templateData = {
            date: formattedDate,
            projectNumber: projectNumber,
            inspectorName: inspectorName,
            inspectorInitials: inspectorInitials,
            client: clientName,
            contact: clientContact,
            clientPhone: clientPhone,
            clientFax: clientFax,
            projectSite: siteName,
            workLocation: workLocation,
            contractor: contractor,
            personnelCount: String(personnelCount),
            contractorPhone: contractorPhone,
            contractorFax: contractorFax,
            startTime: startTime,
            endTime: endTime,
            negativePressure: negativePressure,
            samples: samples,
            logEntries: logEntries,
            photoLog: photoLogFlat,
            photoLogRows: photoLogRows,
            image: signatureBase64 || null
        };

        // Load the Word template
        showNotification('Loading template...');
        const TEMPLATE_VERSION = '2.0';
        const templatePath = './templates/Daily Log Template.docx';
        const cacheBuster = `?v=${TEMPLATE_VERSION}&t=${Date.now()}`;
        const templateUrl = templatePath + cacheBuster;

        fetch(templateUrl, { cache: 'no-store', headers: { 'Cache-Control': 'no-cache' } })
            .then(response => {
                if (!response.ok) throw new Error(`Failed to load template: ${response.statusText}`);
                return response.arrayBuffer();
            })
            .then(arrayBuffer => {
                const zip = new PizZipClass(arrayBuffer);
                repairDocxPlaceholderTags(zip);
                const docOptions = {
                    paragraphLoop: true,
                    linebreaks: true,
                    delimiters: { start: '{', end: '}' }
                };
                const signatureImageModule = typeof createSignatureImageModule === 'function' ? createSignatureImageModule() : null;
                if (signatureImageModule) docOptions.modules = [signatureImageModule];
                const doc = new DocxtemplaterClass(zip, docOptions);

                try {
                    doc.render(templateData);
                    processPhotoLogInDocx(doc.getZip());
                } catch (error) {
                    console.error('Docxtemplater render error:', error);
                    if (error.properties && error.properties.errors) {
                        const errorMessages = error.properties.errors.map(e => e.message || e).join('; ');
                        showNotification(`Template error: ${errorMessages}`, true);
                    } else {
                        showNotification(`Template rendering failed: ${error.message}`, true);
                    }
                    throw error;
                }

                const blob = doc.getZip().generate({
                    type: 'blob',
                    mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
                });

                const fileName = `Daily_Log_${projectNumber}_${formattedDate.replace(/\//g, '_')}.docx`;
                const url = window.URL.createObjectURL(blob);
                const link = document.createElement('a');
                link.href = url;
                link.download = fileName;
                document.body.appendChild(link);
                link.click();
                document.body.removeChild(link);
                window.URL.revokeObjectURL(url);

                showNotification('Daily log document generated successfully.');
            })
            .catch(error => {
                console.error('Error generating daily log document:', error);
                showNotification('Failed to generate document. Check the console for details.', true);
            });
    } catch (error) {
        console.error('Error generating daily log:', error);
        showNotification('Failed to generate document. Please try again.', true);
    }
}

// ============================================
// NOTIFICATION HELPER
// ============================================

function showNotification(message, isError = false) {
    const area = document.getElementById('notification-area');
    if (!area) {
        if (isError) console.error(message);
        else console.log(message);
        return;
    }
    
    const bgColor = isError ? '#dc2626' : '#16a34a';
    const notification = document.createElement('div');
    notification.style.cssText = `padding: 12px 16px; border-radius: 8px; box-shadow: 0 4px 12px rgba(0,0,0,0.15); color: white; font-size: 14px; font-weight: 500; background: ${bgColor}; margin-bottom: 8px; animation: notifSlideIn 0.3s ease-out;`;
    notification.textContent = message;
    // Ensure animation keyframes exist
    if (!document.getElementById('notif-anim-styles')) {
        const style = document.createElement('style');
        style.id = 'notif-anim-styles';
        style.textContent = `@keyframes notifSlideIn { from { opacity:0; transform:translateX(100%); } to { opacity:1; transform:translateX(0); } } @keyframes notifSlideOut { from { opacity:1; transform:translateX(0); } to { opacity:0; transform:translateX(100%); } }`;
        document.head.appendChild(style);
    }
    area.appendChild(notification);
    
    setTimeout(() => {
        notification.style.animation = 'notifSlideOut 0.3s ease-in forwards';
        setTimeout(() => notification.remove(), 300);
    }, 3000);
}

// ============================================
// UTILITY FUNCTIONS
// ============================================

/**
 * Format a phone number as (XXX) XXX-XXXX
 * @param {string} value - The input value to format
 * @returns {string} - Formatted phone number
 */
function formatPhoneNumber(value) {
    if (!value) return '';
    // Remove all non-digit characters
    const digits = value.replace(/\D/g, '');
    
    // Limit to 10 digits
    const limited = digits.slice(0, 10);
    
    // Format based on length
    if (limited.length === 0) return '';
    if (limited.length <= 3) return `(${limited}`;
    if (limited.length <= 6) return `(${limited.slice(0, 3)}) ${limited.slice(3)}`;
    return `(${limited.slice(0, 3)}) ${limited.slice(3, 6)}-${limited.slice(6)}`;
}

/**
 * Apply phone number formatting to an input element
 * @param {HTMLInputElement} input - The input element to format
 */
function applyPhoneFormatting(input) {
    if (!input) return;
    
    // Format on input
    input.addEventListener('input', (e) => {
        const cursorPosition = e.target.selectionStart;
        const oldValue = e.target.value;
        const oldLength = oldValue.length;
        const formatted = formatPhoneNumber(e.target.value);
        e.target.value = formatted;
        
        // Adjust cursor position to account for formatting characters
        const newLength = formatted.length;
        const lengthDiff = newLength - oldLength;
        
        // Calculate new cursor position
        let newPosition = cursorPosition + lengthDiff;
        
        // If we're in the middle of typing, try to keep cursor in a logical position
        if (cursorPosition === oldLength) {
            // Cursor was at the end, keep it at the end
            newPosition = formatted.length;
        } else {
            // Cursor was in the middle, try to maintain relative position
            // Count digits before cursor in old value
            const digitsBefore = oldValue.slice(0, cursorPosition).replace(/\D/g, '').length;
            // Find position in new value where we have the same number of digits
            let digitCount = 0;
            for (let i = 0; i < formatted.length; i++) {
                if (/\d/.test(formatted[i])) {
                    digitCount++;
                    if (digitCount === digitsBefore) {
                        newPosition = i + 1;
                        break;
                    }
                }
            }
        }
        
        e.target.setSelectionRange(newPosition, newPosition);
    });
    
    // Format existing value if any
    if (input.value) {
        input.value = formatPhoneNumber(input.value);
    }
}

function createModal(title, content, onSave) {
    // Only one modal at a time — stacked overlays block text input on the visible form.
    closeAllModals();

    const modal = document.createElement('div');
    modal.className = 'modal active';
    const modalContent = document.createElement('div');
    modalContent.className = 'modal-content';
    modalContent.style.maxWidth = '600px';
    modalContent.innerHTML = `
        <h3 class="text-xl font-semibold mb-4">${title}</h3>
        ${content}
        <div class="modal-footer flex justify-end gap-3 mt-6">
            <button type="button" class="btn btn-secondary modal-cancel-btn">Cancel</button>
            <button type="button" class="btn btn-primary modal-save-btn">Save</button>
        </div>
    `;
    
    modal.appendChild(modalContent);
    
    // Track mouse down position to prevent closing when dragging from inside modal
    let mouseDownOnBackdrop = false;
    
    modal.addEventListener('mousedown', (e) => {
        // Only track if mousedown was on the backdrop itself
        mouseDownOnBackdrop = (e.target === modal);
    });
    
    // Handle backdrop click to close (only closes if both mousedown and mouseup happened on backdrop)
    modal.addEventListener('click', (e) => {
        // Only close if the click started AND ended on the backdrop
        if (e.target === modal && mouseDownOnBackdrop) {
            dismissModal(modal);
        }
        // Reset the flag
        mouseDownOnBackdrop = false;
    });
    
    // Handle Cancel button
    const cancelBtn = modalContent.querySelector('.modal-cancel-btn');
    if (cancelBtn) {
        cancelBtn.addEventListener('click', (e) => {
            e.preventDefault();
            e.stopPropagation();
            dismissModal(modal);
        });
    }
    
    // Handle Save button (supports both sync and async onSave callbacks)
    const saveBtn = modalContent.querySelector('.modal-save-btn');
    if (saveBtn) {
        saveBtn.addEventListener('click', async (e) => {
            e.preventDefault();
            e.stopPropagation();
            const result = onSave();
            // Handle async callbacks (Promises)
            if (result && typeof result.then === 'function') {
                const asyncResult = await result;
                if (asyncResult !== false) {
                    // Only remove if modal is still in DOM (async flow may have removed it)
                    if (modal.parentNode) dismissModal(modal);
                }
            } else if (result !== false) {
                dismissModal(modal);
            }
        });
    }
    
    document.body.appendChild(modal);
    
    // Focus first input and apply phone formatting
    setTimeout(() => {
        const firstInput = modalContent.querySelector('input:not([type="checkbox"]), select, textarea');
        if (firstInput) {
            firstInput.focus();
        }
        // Apply phone formatting to all phone inputs
        const phoneInputs = modalContent.querySelectorAll('input[type="tel"]');
        phoneInputs.forEach(input => applyPhoneFormatting(input));
    }, 50);
    
    return modal;
}

function saveCurrentProject() {
    if (!currentProject) return;
    
    // Sync material totalQuantity with actual building space assignments
    // This prevents totalQuantity from being stale (bumped up but never reduced)
    syncMaterialTotals();
    
    currentProject.lastModified = new Date().toISOString();
    localStorage.setItem(STORAGE_KEY_PREFIX + currentProject.id, JSON.stringify(currentProject));
    _publishCurrentProject();
}

// Ensure each project material's totalQuantity is at least as large as the sum of
// building space assignments. This catches edge cases where the bump in 
// openSpaceMaterialModal didn't fire (e.g., materials added via quick-add modal).
// Only bumps UP, never reduces — preserves user-declared totals.
function syncMaterialTotals() {
    if (!currentProject) return;
    if (!currentProject.materials) currentProject.materials = [];

    const buildings = currentProject.buildings || [];

    // Promote space-only materials to the site materials list and link materialId
    buildings.forEach(building => {
        (building.spaces || []).forEach(space => {
            (space.materials || []).forEach(sm => {
                const name = (sm.name || sm.materialName || '').trim();
                if (!name) return;
                let siteMat = sm.materialId
                    ? currentProject.materials.find(m => m.id === sm.materialId)
                    : null;
                if (!siteMat) {
                    siteMat = findOrCreateSiteMaterial(name, sm.unit || 'SF', sm.quantity || 0);
                }
                if (!siteMat) return;
                sm.materialId = siteMat.id;
                sm.name = siteMat.name;
                if (!sm.unit) sm.unit = siteMat.unit;
            });
        });
    });
    
    currentProject.materials.forEach(material => {
        const matName = (material.name || '').trim().toLowerCase();
        let buildingTotal = 0;
        
        buildings.forEach(building => {
            (building.spaces || []).forEach(space => {
                (space.materials || []).forEach(sm => {
                    const smName = (sm.name || '').trim().toLowerCase();
                    if (sm.materialId === material.id || smName === matName) {
                        buildingTotal += Number(sm.quantity) || 0;
                    }
                });
            });
        });
        
        // Only bump UP — never reduce the user's declared total
        if (buildingTotal > (Number(material.totalQuantity) || 0)) {
            material.totalQuantity = buildingTotal;
        }
    });
}

function showError(msg) {
    const el = document.getElementById('oversight-project-error');
    if (el) {
        el.textContent = msg;
        el.classList.remove('hidden');
    }
    const content = document.getElementById('oversight-project-content');
    if (content) content.classList.add('hidden');
}

function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
}

function escapeHtml(text) {
    if (!text) return '';
    const div = document.createElement('div');
    div.textContent = text;
    // Also escape double quotes for safe use in HTML attributes (e.g. value="...")
    return div.innerHTML.replace(/"/g, '&quot;');
}

/**
 * Remove all modal overlays from the DOM. Prevents stacked modals from
 * leaving an invisible full-screen layer that blocks text input.
 */
function closeAllModals() {
    document.querySelectorAll('.modal').forEach(m => m.remove());
}

/**
 * Remove stuck/orphaned modal elements from the DOM.
 * Redundancy against a recurring bug where text inputs in modals become
 * un-editable because a previous modal failed to clean up, leaving an
 * invisible overlay intercepting clicks. Safe to call any time; only
 * removes modals that are clearly broken or have already been visually
 * dismissed (no .active class).
 */
function cleanupOrphanedModals() {
    document.querySelectorAll('.modal').forEach(m => {
        const hasContent = !!m.querySelector('.modal-content');
        const isActive = m.classList.contains('active');
        if (!isActive || !hasContent) {
            m.remove();
        }
    });
}

function dismissModal(modal) {
    if (modal && modal.parentNode) modal.remove();
    cleanupOrphanedModals();
}

// Safe-image-src helper. Photos stored in projects round-trip through Excel and
// could in principle be tampered (e.g. javascript: or data:text/html). Only
// allow well-formed data:image/* base64 URLs; anything else collapses to a
// 1x1 transparent PNG placeholder so a malicious string can never reach
// an <img src=...> attribute as code.
const SAFE_IMAGE_FALLBACK = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNgAAIAAAUAAen63NgAAAAASUVORK5CYII=';
const _SAFE_IMG_HEADER_RE = /^data:image\/(png|jpe?g|gif|webp|bmp|svg\+xml);base64,/i;
function safeImageSrc(value) {
    if (typeof value !== 'string') return SAFE_IMAGE_FALLBACK;
    const trimmed = value.trim();
    const headerMatch = _SAFE_IMG_HEADER_RE.exec(trimmed);
    if (!headerMatch) return SAFE_IMAGE_FALLBACK;
    const payload = trimmed.slice(headerMatch[0].length);
    if (payload.length === 0) return SAFE_IMAGE_FALLBACK;
    if (/[^A-Za-z0-9+/=\s]/.test(payload)) return SAFE_IMAGE_FALLBACK;
    return trimmed.replace(/"/g, '');
}

function generateId() {
    return Date.now().toString(36) + Math.random().toString(36).substr(2);
}

/**
 * Resize and compress image to base64 (max 1200px, JPEG 0.8)
 * @param {File} file - Image file
 * @returns {Promise<string>} Base64 data URL
 */
function compressImageToBase64(file) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            const MAX_DIM = 1200;
            let w = img.width, h = img.height;
            if (w > MAX_DIM || h > MAX_DIM) {
                if (w > h) {
                    h = Math.round(h * MAX_DIM / w);
                    w = MAX_DIM;
                } else {
                    w = Math.round(w * MAX_DIM / h);
                    h = MAX_DIM;
                }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w;
            canvas.height = h;
            const ctx = canvas.getContext('2d');
            ctx.drawImage(img, 0, 0, w, h);
            try {
                const dataUrl = canvas.toDataURL('image/jpeg', 0.8);
                resolve(dataUrl);
            } catch (e) {
                reject(e);
            }
        };
        img.onerror = () => {
            URL.revokeObjectURL(url);
            reject(new Error('Failed to load image'));
        };
        img.src = url;
    });
}

/**
 * Compress image to a Uint8Array of JPEG bytes (disk-storage path).
 * @param {File|Blob} file
 * @returns {Promise<Uint8Array>}
 */
function compressImageToBuffer(file) {
    return new Promise((resolve, reject) => {
        const img = new Image();
        const url = URL.createObjectURL(file);
        img.onload = () => {
            URL.revokeObjectURL(url);
            const MAX_DIM = 1200;
            let w = img.width, h = img.height;
            if (w > MAX_DIM || h > MAX_DIM) {
                if (w > h) { h = Math.round(h * MAX_DIM / w); w = MAX_DIM; }
                else { w = Math.round(w * MAX_DIM / h); h = MAX_DIM; }
            }
            const canvas = document.createElement('canvas');
            canvas.width = w; canvas.height = h;
            canvas.getContext('2d').drawImage(img, 0, 0, w, h);
            canvas.toBlob(blob => {
                if (!blob) { reject(new Error('Canvas toBlob failed')); return; }
                blob.arrayBuffer().then(buf => resolve(new Uint8Array(buf))).catch(reject);
            }, 'image/jpeg', 0.8);
        };
        img.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Failed to load image')); };
        img.src = url;
    });
}

/**
 * Save a photo file to the project's photos folder on disk.
 * @param {string} projectId
 * @param {string} photoId  - unique ID used as the file stem
 * @param {File|Blob} file
 * @returns {Promise<string|null>} fileId (e.g. "ph_abc.jpg") on success, null on failure
 */
async function savePhotoToProject(projectId, photoId, file) {
    if (!window.electronAPI?.saveProjectFile) return null;
    try {
        const buffer = await compressImageToBuffer(file);
        const fileId = photoId + '.jpg';
        const result = await window.electronAPI.saveProjectFile(projectId, 'photos', fileId, buffer);
        if (!result?.success) throw new Error(result?.error || 'Save failed');
        return fileId;
    } catch (err) {
        console.error('[savePhotoToProject] error:', err);
        return null;
    }
}

/**
 * Read a photo object and return a URL suitable for an <img src>.
 * For disk-based photos (fileId), returns a blob: URL (caller should revoke).
 * For legacy base64 photos, returns the data URL directly.
 * @param {object} photo  - photo object with optional fileId and/or base64
 * @param {string} projectId
 * @returns {Promise<string|null>}
 */
async function readPhotoAsObjectUrl(photo, projectId) {
    if (!photo) return null;
    if (photo.fileId && window.electronAPI?.readProjectFile) {
        try {
            const result = await window.electronAPI.readProjectFile(projectId, 'photos', photo.fileId);
            if (result?.success && result.data) {
                return URL.createObjectURL(new Blob([result.data], { type: 'image/jpeg' }));
            }
        } catch (err) {
            console.error('[readPhotoAsObjectUrl] error:', err);
        }
    }
    // Legacy base64 fallback
    return photo.base64 ? safeImageSrc(photo.base64) : null;
}

/**
 * Load all `.disk-photo` images inside a container element.
 * Images with `data-project-id` and `data-file-id` attrs are loaded from disk.
 * @param {Element} container
 */
async function loadDiskPhotosInContainer(container) {
    if (!container || !window.electronAPI?.readProjectFile) return;
    const imgs = container.querySelectorAll('img.disk-photo[data-file-id]');
    await Promise.all(Array.from(imgs).map(async (img) => {
        if (img.dataset.loaded) return;
        const projectId = img.dataset.projectId;
        const fileId = img.dataset.fileId;
        if (!projectId || !fileId) return;
        try {
            const result = await window.electronAPI.readProjectFile(projectId, 'photos', fileId);
            if (result?.success && result.data) {
                const objectUrl = URL.createObjectURL(new Blob([result.data], { type: 'image/jpeg' }));
                img.src = objectUrl;
                img.dataset.loaded = '1';
            }
        } catch (err) {
            console.error('[loadDiskPhotosInContainer] error:', err);
        }
    }));
}

// ============================================
// WORKER ROSTER DOCUMENT EXPORT
// ============================================

function buildWorkerRosterTemplateData(project) {
    const workerRoster = project.workerRoster || [];
    const parseDate = (dateValue) => {
        if (!dateValue) return null;
        let date;
        if (typeof dateValue === 'number') {
            date = new Date(dateValue);
        } else if (typeof dateValue === 'string') {
            date = new Date(dateValue + (dateValue.includes('T') ? '' : 'T00:00:00'));
        } else {
            return null;
        }
        return isNaN(date.getTime()) ? null : date;
    };
    const formatHeaderDate = (dateValue) => {
        const date = parseDate(dateValue);
        if (!date) return '';
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        const yyyy = date.getFullYear();
        return `${mm}-${dd} ${yyyy}`;
    };
    const formatCertDate = (dateValue) => {
        const date = parseDate(dateValue);
        if (!date) return '';
        const mm = String(date.getMonth() + 1).padStart(2, '0');
        const dd = String(date.getDate()).padStart(2, '0');
        const yy = String(date.getFullYear()).slice(-2);
        return `${mm}/${dd}/${yy}`;
    };
    const formatDate = (dateValue) => {
        if (!dateValue) return '';
        const date = parseDate(dateValue);
        if (!date) return '';
        return `${String(date.getMonth() + 1).padStart(2, '0')}/${String(date.getDate()).padStart(2, '0')}/${date.getFullYear()}`;
    };

    const ATTENDANCE_COLS = 10;
    const sortedLogs = (project.dailyLogs || []).slice().sort((a, b) => (a.date || '').localeCompare(b.date || ''));
    const distinctDates = [];
    const workersByDate = new Map();
    for (const log of sortedLogs) {
        const d = log.date || '';
        if (!d) continue;
        if (!workersByDate.has(d)) {
            workersByDate.set(d, { ids: new Set(), names: new Set() });
            distinctDates.push(d);
        }
        const bucket = workersByDate.get(d);
        for (const w of (log.workers || [])) {
            if (w && w.id) bucket.ids.add(String(w.id));
            if (w && w.name) bucket.names.add(String(w.name).trim().toLowerCase());
        }
    }
    const usedDates = distinctDates.slice(0, ATTENDANCE_COLS);
    const dateHeaders = {};
    for (let i = 0; i < ATTENDANCE_COLS; i++) {
        dateHeaders['date' + (i + 1)] = formatHeaderDate(usedDates[i]);
    }

    const buildMarks = (worker) => {
        const idStr = worker && worker.id ? String(worker.id) : '';
        const nameKey = (worker && worker.name) ? String(worker.name).trim().toLowerCase() : '';
        const marks = {};
        for (let i = 0; i < ATTENDANCE_COLS; i++) {
            const d = usedDates[i];
            let present = false;
            if (d) {
                const bucket = workersByDate.get(d);
                if (bucket) {
                    present = (idStr && bucket.ids.has(idStr)) ||
                              (!!nameKey && bucket.names.has(nameKey));
                }
            }
            marks['mark' + (i + 1)] = present ? 'X' : '';
        }
        return marks;
    };

    const roster = workerRoster.map(w => {
        const dateOrBlank = (dateVal, exp) => {
            const fmt = formatCertDate(dateVal);
            return exp ? fmt : '';
        };
        const dateOrBlankRed = (dateVal, exp) => {
            const fmt = formatCertDate(dateVal);
            return exp ? '' : fmt;
        };
        const aheraExpired = isDateExpired(w.aheraExpiration);
        const medicalExpired = isDateExpired(w.medicalExpiration);
        const respiratorExpired = isDateExpired(w.respiratorFitExpiration);
        const leadExpired = isDateExpired(w.leadExpiration);
        const leadMedExpired = isDateExpired(w.leadMedExpiration);
        return {
            workerName: w.name || '',
            ...buildMarks(w),
            aheraExp: dateOrBlankRed(w.aheraExpiration, aheraExpired),
            aheraExpired: dateOrBlank(w.aheraExpiration, aheraExpired),
            sOrW: w.certificationType === 'S' ? 'S' : 'W',
            medicalExp: dateOrBlankRed(w.medicalExpiration, medicalExpired),
            medicalExpired: dateOrBlank(w.medicalExpiration, medicalExpired),
            respiratorExp: dateOrBlankRed(w.respiratorFitExpiration, respiratorExpired),
            respiratorExpired: dateOrBlank(w.respiratorFitExpiration, respiratorExpired),
            leadExp: dateOrBlankRed(w.leadExpiration, leadExpired),
            leadExpired: dateOrBlank(w.leadExpiration, leadExpired),
            leadMedExp: dateOrBlankRed(w.leadMedExpiration, leadMedExpired),
            leadMedExpired: dateOrBlank(w.leadMedExpiration, leadMedExpired)
        };
    });

    const COLS_PER_ROW = 2;
    const dailyRoster = sortedLogs.map(log => {
        const workers = log.workers || [];
        const names = workers.map(w => w.name || 'Worker');
        const rows = [];
        for (let i = 0; i < names.length; i += COLS_PER_ROW) {
            const chunk = names.slice(i, i + COLS_PER_ROW);
            rows.push({ cell1: chunk[0] || '', cell2: chunk[1] || '' });
        }
        if (rows.length === 0) rows.push({ cell1: '', cell2: '' });
        return {
            date: formatDate(log.date) || '',
            workerList: workers.map((w, i) => ({ dailyWorkersName: (w.name || 'Worker') + (i < workers.length - 1 ? '\n' : '') })),
            workerRows: rows
        };
    });

    return {
        client: project.clientName || '',
        pjNumber: project.projectNumber || '',
        ...dateHeaders,
        roster,
        dailyRoster
    };
}

async function exportWorkerRosterDoc(project) {
    project = project || currentProject;
    if (!project) {
        showNotification('No project loaded.', true);
        return;
    }
    const workers = project.workerRoster || [];
    if (workers.length === 0) {
        showNotification('Add workers to the roster before exporting.', true);
        return;
    }

    const DocxtemplaterClass = window.Docxtemplater || (typeof Docxtemplater !== 'undefined' ? Docxtemplater : null);
    const PizZipClass = window.PizZip || (typeof PizZip !== 'undefined' ? PizZip : null);
    if (!DocxtemplaterClass || !PizZipClass) {
        showNotification('Document generation library is not loaded. Please refresh the page.', true);
        return;
    }

    try {
        showNotification('Generating worker roster…');
        const templateData = buildWorkerRosterTemplateData(project);
        const cacheBuster = `?t=${Date.now()}`;
        const response = await fetch('templates/Worker Roster Template.docx' + cacheBuster, {
            cache: 'no-store',
            headers: { 'Cache-Control': 'no-cache' }
        });
        if (!response.ok) {
            showNotification('Worker Roster template not found.', true);
            return;
        }
        const arrayBuffer = await response.arrayBuffer();
        const zip = new PizZipClass(arrayBuffer);
        repairDocxPlaceholderTags(zip);
        const docOptions = {
            paragraphLoop: true,
            linebreaks: true,
            delimiters: { start: '{', end: '}' }
        };
        const signatureImageModule = typeof createSignatureImageModule === 'function' ? createSignatureImageModule() : null;
        if (signatureImageModule) docOptions.modules = [signatureImageModule];
        const doc = new DocxtemplaterClass(zip, docOptions);
        doc.render(templateData);
        applyWorkerRosterExpiredRed(doc.getZip(), templateData.roster);
        const blob = doc.getZip().generate({
            type: 'blob',
            mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        });
        const fileName = `${(project.projectNumber || 'Project').replace(/[^\w\-]+/g, '_')}_Worker_Roster.docx`;
        if (typeof saveAs !== 'undefined') {
            saveAs(blob, fileName);
        } else {
            const url = window.URL.createObjectURL(blob);
            const link = document.createElement('a');
            link.href = url;
            link.download = fileName;
            document.body.appendChild(link);
            link.click();
            document.body.removeChild(link);
            window.URL.revokeObjectURL(url);
        }
        showNotification('Worker roster exported.');
    } catch (e) {
        console.error('Worker roster export failed', e);
        showNotification('Failed to export worker roster. Check the console.', true);
    }
}

// Export functions for onclick handlers and shell.js (js/shell.js calls window.*Modal)
window.openEditProjectModal = openEditProjectModal;
window.openAddBuildingModal = openAddBuildingModal;
window.openAddMaterialModal = openAddMaterialModal;
window.openAddContainmentModal = openAddContainmentModal;
window.openAddAirSampleModal = openAddAirSampleModal;
window.openProjectDailyLogModal = openProjectDailyLogModal;
window.openProjectDailyLogEntryModal = openProjectDailyLogEntryModal;
window.openProjectDailyLogEntryEditModal = openProjectDailyLogEntryEditModal;
window.saveCurrentProject = saveCurrentProject;
window.openAddSpaceFromHeader = openAddSpaceFromHeader;
window.openAddSpaceModal = openAddSpaceModal;
window.openEditBuildingModal = openEditBuildingModal;
window.deleteBuilding = deleteBuilding;
window.openEditSpaceModal = openEditSpaceModal;
window.deleteSpace = deleteSpace;
window.openAddMaterialToSpaceModal = openAddMaterialToSpaceModal;
window.deleteMaterialFromSpace = deleteMaterialFromSpace;
window.openEditMaterialModal = openEditMaterialModal;
window.deleteMaterial = deleteMaterial;
window.openBulkSampleModal = openBulkSampleModal;
window.openPrintBulkSamplesModal = openPrintBulkSamplesModal;
window.openAddWipeSampleModal = openAddWipeSampleModal;
window.openEditWipeSampleModal = openEditWipeSampleModal;
window.deleteWipeSample = deleteWipeSample;
window.openPrintWipeSamplesModal = openPrintWipeSamplesModal;
window.getProjectHazardSummary = getProjectHazardSummary;
window.getAirSampleHazardType = getAirSampleHazardType;
window.hazardTypeLabel = hazardTypeLabel;
window.openEditContainmentModal = openEditContainmentModal;
window.deleteContainment = deleteContainment;
window.openEditAirSampleModal = openEditAirSampleModal;
window.deleteAirSample = deleteAirSample;
window.openPrintAirSamplesModal = openPrintAirSamplesModal;
window.openEditWorkerModal = openEditWorkerModal;
window.exportWorkerRosterDoc = exportWorkerRosterDoc;
window.getContainmentDisplayName = getContainmentDisplayName;

// ============================================================
// DOCUMENT MANAGEMENT
// ============================================================

/**
 * Add a document to the current project from the desktop file system.
 * Opens a native file picker, asks for a document name, then saves to disk.
 */
async function openAddDocumentModal() {
    if (!currentProject) { showNotification('No project loaded.', true); return; }
    if (!window.electronAPI?.openFileDialog) { showNotification('File picker not available.', true); return; }

    const result = await window.electronAPI.openFileDialog({
        title: 'Select Document',
        filters: [
            { name: 'Documents', extensions: ['pdf', 'docx', 'doc', 'png', 'jpg', 'jpeg', 'gif', 'webp'] },
            { name: 'PDF Files', extensions: ['pdf'] },
            { name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'gif', 'webp'] },
            { name: 'All Files', extensions: ['*'] },
        ],
    });

    if (!result?.success || result.canceled) return;
    if (!result.data) { showNotification('Could not read file.', true); return; }

    // Ask for a name (styled modal; window.prompt is unsupported in Electron)
    const defaultName = (result.fileName || '').replace(/\.[^.]+$/, '') || 'Document';
    const docName = await window.showPromptModal({ title: 'Name Document', label: 'Document name', defaultValue: defaultName, okText: 'Add' });
    if (docName === null) return;
    const trimmedName = (docName || '').trim() || defaultName;

    // Generate fileId from extension
    const ext = result.ext || 'pdf';
    const docId = generateId();
    const fileId = `doc_${docId}.${ext}`;
    const mimeType = getMimeTypeFromExt(ext, result.fileName || '');

    const saveResult = await window.electronAPI.saveProjectFile(currentProject.id, 'documents', fileId, result.data);
    if (!saveResult?.success) {
        showNotification('Failed to save document: ' + (saveResult?.error || ''), true);
        return;
    }

    if (!Array.isArray(currentProject.documents)) currentProject.documents = [];
    currentProject.documents.push({
        id: docId,
        name: trimmedName,
        fileId,
        mimeType,
        addedAt: new Date().toISOString(),
        sizeBytes: result.sizeBytes || (result.data ? result.data.byteLength || result.data.length : 0),
    });

    saveCurrentProject();
    showNotification(`"${trimmedName}" added to Documents.`);
    if (window.OverShell?.renderAll) window.OverShell.renderAll();
}

/**
 * Return MIME type from file extension.
 */
function getMimeTypeFromExt(ext, fileName) {
    const e = (ext || '').toLowerCase();
    const map = {
        pdf: 'application/pdf',
        docx: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
        doc: 'application/msword',
        png: 'image/png',
        jpg: 'image/jpeg',
        jpeg: 'image/jpeg',
        gif: 'image/gif',
        webp: 'image/webp',
    };
    return map[e] || 'application/octet-stream';
}

/**
 * "Scan with iPhone" block for the macOS document import modal. The button
 * opens the system menu listing nearby iPhones; choosing Scan Documents there
 * starts the phone's live scanner, and the scan arrives through the modal's
 * onWirelessDocumentReceived listener like an AirDropped document.
 */
function buildIphoneScanSection() {
    const section = document.createElement('div');
    section.style.cssText = 'padding:1rem 1.25rem;background:#f9fafb;border:1px solid #e5e7eb;border-radius:0.5rem;margin-bottom:1.25rem;';
    section.innerHTML = `
        <p class="text-sm font-semibold text-gray-700 mb-2">Or scan a paper document</p>
        <div style="display:flex;align-items:center;gap:12px;flex-wrap:wrap;">
            <button type="button" class="btn btn-secondary" id="wdoc-scan-btn">Scan with iPhone</button>
            <span id="wdoc-scan-hint" class="text-xs text-gray-500" style="flex:1;min-width:200px;"></span>
        </div>
    `;
    const button = section.querySelector('#wdoc-scan-btn');
    const hint = section.querySelector('#wdoc-scan-hint');
    const idleHint = 'Opens the document scanner on your iPhone. The scan appears below.';
    const setHint = (text, isError) => {
        hint.textContent = text;
        hint.style.color = isError ? '#dc2626' : '';
    };
    setHint(idleHint, false);

    let scanning = false;
    button.addEventListener('click', async () => {
        if (scanning) {
            // A scan abandoned on the phone reports nothing back, so the
            // inspector ends the wait here.
            await window.electronAPI.cancelDocumentScan().catch(() => {});
            return;
        }
        scanning = true;
        button.textContent = 'Cancel Scan';
        setHint('Choose Scan Documents under your iPhone, scan the pages, then tap Save on the phone.', false);
        let result;
        try {
            result = await window.electronAPI.scanDocumentWithIphone();
        } catch (err) {
            result = { success: false, error: err.message };
        }
        scanning = false;
        button.textContent = 'Scan with iPhone';
        if (result?.success) setHint(idleHint, false);
        else setHint(result?.error || 'The scan did not complete.', true);
    });
    return section;
}

/**
 * Open the wireless document import modal (Wi-Fi Direct + phone browser scanner).
 */
async function openWirelessDocumentImportModal() {
    if (!currentProject) { showNotification('No project loaded.', true); return; }
    if (!window.electronAPI?.startWirelessDocumentImport) {
        showNotification('Wireless document upload is not available in this version.', true);
        return;
    }

    closeAllModals();
    const onMac = isMacDesktop();
    const modal = document.createElement('div');
    modal.className = 'modal active';
    modal.innerHTML = `
        <div class="modal-content" style="max-width:560px;">
            <h3>Add Document from Phone</h3>
            <p class="text-sm text-gray-600" style="margin-top:0;">
                ${onMac
                    ? 'AirDrop a document from your iPhone to this Mac, then name it here.'
                    : 'Your phone will connect to this PC wirelessly and open a document scanner in its browser.'}
            </p>
            <div id="wdoc-status" style="margin-top:12px;color:#6b7280;font-size:.85rem;">
                ${onMac ? 'Getting ready to receive documents' : 'Starting Wi-Fi Direct connection'}&hellip;
            </div>
            <div id="wdoc-qr-section" style="display:none;margin-top:16px;">
                <div id="wdoc-airdrop-info" style="display:none;"></div>
                <div id="wdoc-qr-row" style="display:flex;gap:16px;align-items:flex-start;flex-wrap:wrap;">
                    <div style="text-align:center;">
                        <div class="text-xs text-gray-500 mb-1">1&nbsp;&nbsp;Join Wi-Fi</div>
                        <img id="wdoc-wifi-qr" src="" alt="Wi-Fi QR" style="width:140px;height:140px;border:1px solid #e5e7eb;border-radius:6px;">
                        <div id="wdoc-ssid" class="text-xs text-gray-500 mt-1"></div>
                    </div>
                    <div style="text-align:center;">
                        <div class="text-xs text-gray-500 mb-1">2&nbsp;&nbsp;Open Scanner</div>
                        <div id="wdoc-url-wait" style="width:140px;height:140px;border:1px dashed #cbd5e1;border-radius:6px;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:6px;color:#94a3b8;font-size:.7rem;text-align:center;padding:8px;">
                            <span style="font-size:1.4rem;">&#128241;</span>
                            <span id="wdoc-wait-text">Waiting for phone to join Wi&#8209;Fi&hellip;</span>
                        </div>
                        <img id="wdoc-url-qr" src="" alt="URL QR" style="display:none;width:140px;height:140px;border:1px solid #e5e7eb;border-radius:6px;">
                        <div id="wdoc-url-caption" class="text-xs text-gray-400 mt-1" style="display:none;">Scan on phone</div>
                    </div>
                </div>
                <div id="wdoc-wifi-warning" class="mt-3 p-3 bg-blue-50 border border-blue-200 rounded text-xs text-blue-700">
                    &#9888; Make sure Wi-Fi is <strong>turned on</strong> on your phone before scanning the Wi-Fi QR code.
                </div>
                <div id="wdoc-received-list" style="margin-top:12px;display:flex;flex-direction:column;gap:6px;"></div>
            </div>
            <div id="wdoc-error" style="display:none;color:#dc2626;font-size:.85rem;margin-top:12px;"></div>
            <div class="modal-footer">
                <button type="button" class="btn btn-secondary" id="wdoc-cancel-btn">Cancel</button>
                <button type="button" class="btn btn-primary" id="wdoc-done-btn" style="display:none;">Done</button>
            </div>
        </div>
    `;
    document.body.appendChild(modal);

    const statusEl = modal.querySelector('#wdoc-status');
    const qrSection = modal.querySelector('#wdoc-qr-section');
    const wifiQrImg = modal.querySelector('#wdoc-wifi-qr');
    const urlQrImg = modal.querySelector('#wdoc-url-qr');
    const ssidEl = modal.querySelector('#wdoc-ssid');
    const receivedList = modal.querySelector('#wdoc-received-list');
    const errorEl = modal.querySelector('#wdoc-error');
    const cancelBtn = modal.querySelector('#wdoc-cancel-btn');
    const doneBtn = modal.querySelector('#wdoc-done-btn');

    const receivedDocs = [];
    let stopListener = null;
    let connPollTimer = null;
    let qr2FallbackTimer = null;

    const stopImport = async () => {
        if (stopListener) { stopListener(); stopListener = null; }
        if (connPollTimer) { clearInterval(connPollTimer); connPollTimer = null; }
        if (qr2FallbackTimer) { clearTimeout(qr2FallbackTimer); qr2FallbackTimer = null; }
        await window.electronAPI.stopWirelessDocumentImport().catch(() => {});
    };

    let closing = false;
    const closeModal = async () => {
        if (closing) return;
        closing = true;
        await stopImport();
        modal.remove();
    };

    cancelBtn.addEventListener('click', closeModal);
    // Same backdrop pattern as other modals: only close when the press started
    // AND ended on the overlay. Selecting text in a name field and releasing
    // outside must not close (and previously crashed the renderer).
    let mouseDownOnBackdrop = false;
    modal.addEventListener('mousedown', (e) => { mouseDownOnBackdrop = (e.target === modal); });
    modal.addEventListener('click', (e) => {
        if (e.target === modal && mouseDownOnBackdrop) closeModal();
        mouseDownOnBackdrop = false;
    });

    // Start the Wi-Fi Direct server
    let startResult;
    try {
        startResult = await window.electronAPI.startWirelessDocumentImport();
    } catch (err) {
        errorEl.textContent = 'Failed to start wireless import: ' + (err.message || '');
        errorEl.style.display = '';
        statusEl.style.display = 'none';
        return;
    }

    if (!startResult?.success) {
        errorEl.textContent = startResult?.error || 'Could not start Wi-Fi Direct connection.';
        errorEl.style.display = '';
        statusEl.style.display = 'none';
        return;
    }

    // macOS: AirDrop instructions replace the Wi-Fi Direct QR codes. The
    // received list, naming fields and Done/save below are shared.
    const airdropMode = startResult.mode === 'airdrop';
    statusEl.style.display = 'none';
    if (airdropMode) {
        modal.querySelector('#wdoc-qr-row').style.display = 'none';
        modal.querySelector('#wdoc-wifi-warning').style.display = 'none';
        const airdropInfo = modal.querySelector('#wdoc-airdrop-info');
        airdropInfo.innerHTML = airdropInstructionsHtml(startResult.macName, {
            title: 'AirDrop a document to this Mac',
            shareStep: 'On your iPhone, open the document or photo and tap <strong>Share</strong>.',
            arrivalStep: 'Documents appear below so you can name them.',
        });
        if (startResult.scanAvailable && window.electronAPI.scanDocumentWithIphone) {
            airdropInfo.appendChild(buildIphoneScanSection());
        }
        airdropInfo.style.display = '';
    } else {
        wifiQrImg.src = startResult.wifiQr;
        ssidEl.textContent = `${startResult.ssid} · ${startResult.password}`;
    }
    qrSection.style.display = '';
    doneBtn.style.display = '';

    // Two-stage QR: show the Wi-Fi QR first, then reveal the upload-page QR once
    // the phone has joined the network (detected via ARP), or after a short
    // fallback timeout so it always appears even if detection is unavailable.
    let qr2Revealed = false;
    const revealUploadQr = (connected) => {
        if (qr2Revealed) return;
        qr2Revealed = true;
        if (connPollTimer) { clearInterval(connPollTimer); connPollTimer = null; }
        if (qr2FallbackTimer) { clearTimeout(qr2FallbackTimer); qr2FallbackTimer = null; }
        const waitEl = modal.querySelector('#wdoc-url-wait');
        const captionEl = modal.querySelector('#wdoc-url-caption');
        if (waitEl) waitEl.style.display = 'none';
        urlQrImg.src = startResult.urlQr;
        urlQrImg.style.display = '';
        if (captionEl) captionEl.style.display = '';
        if (connected) statusEl.textContent = '';
    };

    const pollConnection = async () => {
        try {
            const r = await window.electronAPI.checkWirelessClientConnected?.();
            if (r && r.connected) revealUploadQr(true);
        } catch (e) { /* ignore, fallback timer will reveal */ }
    };
    // AirDrop mode has no Wi-Fi network or scanner page to wait for.
    if (!airdropMode && typeof window.electronAPI.checkWirelessClientConnected === 'function') {
        connPollTimer = setInterval(pollConnection, 2000);
        pollConnection();
    }
    if (!airdropMode) qr2FallbackTimer = setTimeout(() => revealUploadQr(false), 12000);

    // Listen for received documents. Each gets an editable name field so the
    // inspector can name/rename it before saving (prompt() is unsupported in
    // Electron, which previously caused every document to be skipped).
    stopListener = window.electronAPI.onWirelessDocumentReceived(async (payload) => {
        const idx = receivedDocs.length;
        receivedDocs.push(payload);
        if (receivedDocs.length === 1) {
            const hint = document.createElement('p');
            hint.className = 'text-xs text-gray-500';
            hint.style.cssText = 'margin:0 0 6px;';
            hint.textContent = 'Name each document, then tap Done to save.';
            receivedList.appendChild(hint);
        }
        const defaultName = (payload.name || 'document').replace(/\.[^.]+$/, '');
        const item = document.createElement('div');
        item.style.cssText = 'display:flex;align-items:center;gap:8px;padding:8px;background:#f9fafb;border:1px solid #e5e7eb;border-radius:6px;font-size:.82rem;';
        const check = document.createElement('span');
        check.style.color = '#16a34a';
        check.innerHTML = '&#10003;';
        const input = document.createElement('input');
        input.type = 'text';
        input.className = 'wdoc-name-input';
        input.dataset.idx = String(idx);
        input.value = defaultName;
        input.placeholder = 'Document name';
        input.style.cssText = 'flex:1;min-width:0;padding:6px 8px;border:1px solid #d1d5db;border-radius:5px;font-size:.82rem;';
        const size = document.createElement('span');
        size.style.cssText = 'color:#9ca3af;white-space:nowrap;';
        size.textContent = payload.sizeBytes ? (payload.sizeBytes / 1024).toFixed(0) + ' KB' : '';
        item.appendChild(check);
        item.appendChild(input);
        item.appendChild(size);
        receivedList.appendChild(item);
        doneBtn.textContent = `Done (${receivedDocs.length})`;
    });

    doneBtn.addEventListener('click', async () => {
        if (receivedDocs.length === 0) {
            await stopImport();
            modal.remove();
            showNotification('No documents were received.', true);
            return;
        }

        doneBtn.disabled = true;
        cancelBtn.disabled = true;
        doneBtn.textContent = 'Saving\u2026';

        // Read the (possibly edited) names BEFORE removing the modal.
        const nameInputs = Array.from(modal.querySelectorAll('.wdoc-name-input'));
        const nameByIdx = {};
        nameInputs.forEach(inp => { nameByIdx[Number(inp.dataset.idx)] = inp.value.trim(); });

        await stopImport();

        let saved = 0;
        for (let i = 0; i < receivedDocs.length; i++) {
            const doc = receivedDocs[i];
            try {
                const docName = nameByIdx[i] || (doc.name || 'Document').replace(/\.[^.]+$/, '') || 'Document';
                const ext = (doc.name || 'document.pdf').split('.').pop().toLowerCase() || 'pdf';
                const docId = generateId();
                const fileId = `doc_${docId}.${ext}`;
                const copyResult = await window.electronAPI.copyFileToProject(currentProject.id, 'documents', fileId, doc.localPath);
                if (!copyResult?.success) { showNotification(`Failed to save "${docName}".`, true); continue; }
                if (!Array.isArray(currentProject.documents)) currentProject.documents = [];
                currentProject.documents.push({
                    id: docId,
                    name: docName,
                    fileId,
                    mimeType: doc.mimeType || 'application/pdf',
                    addedAt: new Date().toISOString(),
                    sizeBytes: copyResult.sizeBytes || doc.sizeBytes || 0,
                });
                saved++;
            } catch (e) {
                console.error('[wdoc-modal] save error:', e);
            }
        }

        saveCurrentProject();
        modal.remove();
        showNotification(`${saved} document${saved !== 1 ? 's' : ''} saved.`);
        if (window.OverShell?.renderAll) window.OverShell.renderAll();
    });
}

window.openAddDocumentModal = openAddDocumentModal;
window.openWirelessDocumentImportModal = openWirelessDocumentImportModal;
