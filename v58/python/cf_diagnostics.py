"""Readable CF rejection summaries, independent of variable selection."""
import textwrap


def coordinate_names(dataset):
    """Identify dimension and explicitly referenced auxiliary coordinates."""
    names = set()
    for name, var in dataset.variables.items():
        names.update(str(getattr(var, 'coordinates', '')).split())
        if (var.dimensions == (name,) or
                str(getattr(var, 'standard_name', '')).lower() in ('latitude', 'longitude', 'time') or
                str(getattr(var, 'axis', '')).upper() in ('X', 'Y', 'Z', 'T') or
                (var.ndim == 1 and (str(getattr(var, 'positive', '')).lower() in ('up', 'down') or
                                    ' since ' in str(getattr(var, 'units', '')).lower()))):
            names.add(name)
    return names


def rejection_summary(dataset, diagnostics):
    coordinates = coordinate_names(dataset)
    groups = {}
    for item in diagnostics:
        if item.get('accepted') or item['name'] in coordinates:
            continue
        key = (item.get('grid', ''), item.get('reason', ''))
        groups.setdefault(key, []).append(item['name'])
    sections = []
    for i, ((description, reason), names) in enumerate(groups.items(), 1):
        lines = description.splitlines()
        if reason.startswith('CF polygon bounds required;'):
            title = 'Missing cell bounds'
            missing, attributes = [], []
            for issue in reason.split('; ')[1:]:
                if ': referenced CF bounds variable not found: ' in issue:
                    missing.append(issue.split(': referenced CF bounds variable not found: ', 1)[1])
                elif issue.endswith(': missing CF bounds attribute'):
                    attributes.append(issue.split(':', 1)[0])
            geometry = []
            for prefix in ('Grid type:', 'Horizontal dimensions:', 'Longitude:', 'Latitude:'):
                for line in lines:
                    if line.startswith(prefix):
                        value = line.split('; bounds:', 1)[0]
                        if prefix in ('Longitude:', 'Latitude:'):
                            value = value.split(' (', 1)[0]
                        geometry.append(value.replace("'", ''))
            detail = '\n'.join(geometry)
            if missing:
                detail += '\n\nMissing referenced bounds variables:\n' + '\n'.join('  ' + n for n in dict.fromkeys(missing))
            if attributes:
                detail += '\n\nMissing CF bounds attributes:\n' + '\n'.join('  ' + n for n in attributes)
            detail += '\n\n' + ('Curvilinear grids' if 'Grid type: Curvilinear' in lines else 'Non-rectilinear grids') + ' require explicit cell bounds.'
        else:
            title = 'Missing geographic coordinates' if reason.startswith('No geographic ') else 'Grid decoding failed'
            detail = '\n'.join(filter(None, (description, reason)))
        variables = textwrap.fill(', '.join(names), width=58, initial_indent='  ', subsequent_indent='  ', break_long_words=False, break_on_hyphens=False)
        heading = f'[{i}] {title}' if len(groups) > 1 else title
        sections.append(f'{heading}\n\nVariables:\n{variables}\n\n{detail}')
    return 'No supported CF cell variable found.' + ('\n\n' + '\n\n----------------------------------------\n\n'.join(sections) if sections else '\n\nNo displayable data variables. See browser console for details.')
