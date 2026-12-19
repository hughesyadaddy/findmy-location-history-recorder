import math

R_EARTH_M = 6_371_000


def haversine_m(lat1: float, lon1: float, lat2: float, lon2: float) -> float:
    to_rad = math.radians
    d_lat = to_rad(lat2 - lat1)
    d_lon = to_rad(lon2 - lon1)
    a = (
        math.sin(d_lat / 2) ** 2
        + math.cos(to_rad(lat1))
        * math.cos(to_rad(lat2))
        * math.sin(d_lon / 2) ** 2
    )
    return 2 * R_EARTH_M * math.asin(min(1.0, math.sqrt(a)))


def cluster_key(lat: float, lon: float, decimals: int = 3) -> str:
    """~111m cells at 3 decimal places."""
    return f"{round(lat, decimals):.{decimals}f},{round(lon, decimals):.{decimals}f}"