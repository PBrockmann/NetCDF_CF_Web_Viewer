"""Native VTK reference for the regional synthetic CF grid (requires vtk, netCDF4).
Run: python tests/reference_isobands.py oblique_gradient -20 20 5
Writes reference_triangles.vtp and reference_bands.vtp in the current directory.
"""
import argparse
from pathlib import Path
import numpy as np
from netCDF4 import Dataset
import vtk
from vtk.util.numpy_support import numpy_to_vtk

p = argparse.ArgumentParser(description=__doc__)
p.add_argument('variable')
p.add_argument('minimum', type=float)
p.add_argument('maximum', type=float)
p.add_argument('delta', type=float)
a = p.parse_args()
if not (a.maximum > a.minimum and a.delta > 0):
    p.error('Require maximum > minimum and delta > 0')
with Dataset(Path(__file__).parent / 'data/isobands_validation.nc') as ds:
    x, y = np.asarray(ds['lon'][:]), np.asarray(ds['lat'][:])
    values = np.asarray(ds[a.variable][:], dtype=np.float32)
points, cells = vtk.vtkPoints(), vtk.vtkCellArray()
for j, lat in enumerate(y):
    for i, lon in enumerate(x):
        cells.InsertNextCell(4)
        for dx, dy in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]:
            cells.InsertCellPoint(points.InsertNextPoint(lon+dx,lat+dy,0))
poly = vtk.vtkPolyData(); poly.SetPoints(points); poly.SetPolys(cells)
scalars = numpy_to_vtk(values.ravel(), deep=True); scalars.SetName('Values')
poly.GetCellData().SetScalars(scalars)
clean = vtk.vtkCleanPolyData(); clean.SetInputData(poly)
clean.PointMergingOn(); clean.ToleranceIsAbsoluteOn(); clean.SetAbsoluteTolerance(1e-6)
c2p = vtk.vtkCellDataToPointData(); c2p.SetInputConnection(clean.GetOutputPort()); c2p.PassCellDataOff()
tri = vtk.vtkTriangleFilter(); tri.SetInputConnection(c2p.GetOutputPort()); tri.Update()
# Include outer extrema to retain saturated regions outside the chosen range.
lo, hi = tri.GetOutput().GetPointData().GetScalars().GetRange()
thresholds = sorted(set([min(lo,a.minimum), a.minimum, *np.arange(a.minimum+a.delta,a.maximum,a.delta), a.maximum, max(hi,a.maximum)]))
bands = vtk.vtkBandedPolyDataContourFilter(); bands.SetInputConnection(tri.GetOutputPort())
bands.SetScalarModeToValue(); bands.ClippingOff()
for i, v in enumerate(thresholds): bands.SetValue(i,float(v))
bands.Update()
for name, alg in [('reference_triangles',tri),('reference_bands',bands)]:
    writer = vtk.vtkXMLPolyDataWriter(); writer.SetFileName(name+'.vtp'); writer.SetInputConnection(alg.GetOutputPort()); writer.Write()
