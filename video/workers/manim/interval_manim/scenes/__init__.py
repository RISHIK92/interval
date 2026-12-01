from .backoff_jitter import BackoffJitter
from .btree_split import BTreeSplit
from .hash_ring import HashRing
from .latency_distribution import LatencyDistribution
from .queueing_curve import QueueingCurve
from .quorum_overlap import QuorumOverlap

SCENES = {c.__name__: c for c in (HashRing, QueueingCurve, QuorumOverlap, BTreeSplit, LatencyDistribution,
                                  BackoffJitter)}
