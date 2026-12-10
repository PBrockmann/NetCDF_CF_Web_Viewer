# Calculations

Define a new variable using Ferret-inspired `LET name = expression` syntax. Native and calculated variable names are case-sensitive; keywords and reduction operators are case-insensitive. Definitions are lazy and session-local. Existing names cannot be overwritten; circular and forward references are rejected. Delete dependent variables first.

## Arithmetic and conditions

Use `+`, `-`, `*`, `/`, `**`, parentheses and `sqrt`, `abs`, `log`, `log10`, `exp`.

```text
let temp_celsius = temp - 273.15
let wind_speed = sqrt(u*u + v*v)
let land = if phis GT 0 then precip*86400
let ocean = if phis EQ 0 then precip else 0
```

Comparisons: `GT`, `GE`, `LT`, `LE`, `EQ`, `NE`. Logical operators: `AND`, `OR`, `NOT`. An omitted ELSE means MISSING; missing conditions produce missing values.

## Dimension selections and reductions

K/L select one-based vertical/time indices; Z/T select numeric coordinates in native units without interpolation. K/Z and L/T are equivalent for reductions. Use one bracket pair per reference, with comma-separated specifications. Scalar selections precede reductions, which run left to right.

| Operator | Meaning |
| --- | --- |
| @min | Minimum |
| @max | Maximum |
| @sum | Unweighted sum |
| @ave | Cell-width-weighted mean |
| @din | Definite integral |
| @var | Unweighted population variance |
| @std | Unweighted population standard deviation |

```text
let surface = temp[k=1]
let level = temp[z=36]
let mean_temp = temp[l=@ave,k=1]
let integral = temp[z=@din]
let total_precip = precip[t=@din]
let integral_mean = temp[z=@din,t=@ave]
let anomaly = temp - temp[t=@ave]
```

## Integration and weighting

For each valid cell, multiply its value by its positive axis width. `@DIN` sums these products; `@AVE` divides that sum by the sum of widths of valid cells. Both remove the selected dimension. Missing values are excluded; an entirely missing column remains missing. Reductions are sequential, not a joint multidimensional weighted mean.

CF coordinate bounds take precedence. Without bounds, interior interfaces are midpoints and both outer interfaces are extrapolated symmetrically. Invalid bounds, non-monotonic coordinates and singleton axes without bounds are rejected. Common length units are converted to metres and supported fixed-duration time units to seconds. Pressure is integrated in its native units. Calendar months/years are not supported as time units. Sigma/hybrid coordinates and spatially varying layer thicknesses are not converted to physical thicknesses.

## Metadata and Estimate

Leave Long name and Units empty for automatic inference. Explicit entries override inferred metadata. The original long name is retained where possible; ambiguous units remain empty. @DIN multiplies source units by axis units; @AVE preserves source units. Unit products are symbolic, not a general UDUNITS simplification. No automatic conversion of data values is performed for arithmetic expressions.

Estimate reports approximate native reads and decoded bytes per horizontal frame, proposed metadata and weighting sources (CF bounds or inferred bounds). Calculations stream horizontal slices with float64 accumulation. Errors appear in Status; full Python tracebacks are available in the browser console.

## Limitations

Variables must share compatible geographic grids; dimensions are broadcast by name. No regridding or interpolation is performed. Remote reductions may require many requests and temporarily block the interface. @IIN is not implemented.
