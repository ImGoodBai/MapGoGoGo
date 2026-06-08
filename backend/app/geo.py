from __future__ import annotations

from math import asin, ceil, cos, pi, radians, sin, sqrt

import h3


EARTH_RADIUS_M = 6_371_000
GCJ_A = 6_378_245.0
GCJ_EE = 0.00669342162296594323


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    d_lat = radians(lat2 - lat1)
    d_lng = radians(lng2 - lng1)
    a = (
        sin(d_lat / 2) ** 2
        + cos(radians(lat1)) * cos(radians(lat2)) * sin(d_lng / 2) ** 2
    )
    return 2 * EARTH_RADIUS_M * asin(sqrt(a))


def latlng_to_cell(lat: float, lng: float, resolution: int) -> str:
    return h3.latlng_to_cell(lat, lng, resolution)


def in_mainland_china(lat: float, lng: float) -> bool:
    return 3.86 <= lat <= 53.55 and 73.66 <= lng <= 135.05


def _transform_lat(lat: float, lng: float) -> float:
    ret = -100.0 + 2.0 * lng + 3.0 * lat + 0.2 * lat * lat
    ret += 0.1 * lng * lat + 0.2 * sqrt(abs(lng))
    ret += (20.0 * sin(6.0 * lng * pi) + 20.0 * sin(2.0 * lng * pi)) * 2.0 / 3.0
    ret += (20.0 * sin(lat * pi) + 40.0 * sin(lat / 3.0 * pi)) * 2.0 / 3.0
    ret += (160.0 * sin(lat / 12.0 * pi) + 320 * sin(lat * pi / 30.0)) * 2.0 / 3.0
    return ret


def _transform_lng(lat: float, lng: float) -> float:
    ret = 300.0 + lng + 2.0 * lat + 0.1 * lng * lng
    ret += 0.1 * lng * lat + 0.1 * sqrt(abs(lng))
    ret += (20.0 * sin(6.0 * lng * pi) + 20.0 * sin(2.0 * lng * pi)) * 2.0 / 3.0
    ret += (20.0 * sin(lng * pi) + 40.0 * sin(lng / 3.0 * pi)) * 2.0 / 3.0
    ret += (150.0 * sin(lng / 12.0 * pi) + 300.0 * sin(lng / 30.0 * pi)) * 2.0 / 3.0
    return ret


def wgs84_to_gcj02(lat: float, lng: float) -> tuple[float, float]:
    if not in_mainland_china(lat, lng):
        return lat, lng
    d_lat = _transform_lat(lat - 35.0, lng - 105.0)
    d_lng = _transform_lng(lat - 35.0, lng - 105.0)
    rad_lat = lat / 180.0 * pi
    magic = sin(rad_lat)
    magic = 1 - GCJ_EE * magic * magic
    sqrt_magic = sqrt(magic)
    d_lat = (d_lat * 180.0) / ((GCJ_A * (1 - GCJ_EE)) / (magic * sqrt_magic) * pi)
    d_lng = (d_lng * 180.0) / (GCJ_A / sqrt_magic * cos(rad_lat) * pi)
    return lat + d_lat, lng + d_lng


def cell_center(cell_id: str) -> tuple[float, float]:
    lat, lng = h3.cell_to_latlng(cell_id)
    return float(lat), float(lng)


def generate_circle_cells(
    center_lat: float, center_lng: float, radius_m: int, resolution: int
) -> list[dict[str, float | str]]:
    center = latlng_to_cell(center_lat, center_lng, resolution)
    edge_m = h3.average_hexagon_edge_length(resolution, unit="m")
    # A little over-selection keeps the circle filled after distance filtering.
    disk_radius = max(1, ceil(radius_m / max(edge_m * 1.4, 1)) + 2)
    cells: list[dict[str, float | str]] = []
    for cell_id in h3.grid_disk(center, disk_radius):
        lat, lng = cell_center(cell_id)
        if haversine_m(center_lat, center_lng, lat, lng) <= radius_m + edge_m:
            cells.append({"cell_id": cell_id, "lat": lat, "lng": lng})
    cells.sort(key=lambda item: str(item["cell_id"]))
    return cells
