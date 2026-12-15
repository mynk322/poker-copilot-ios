"""Store convolution weights in FP16 while keeping FP32 operators and I/O."""

import argparse

import numpy as np
import onnx
from onnx import TensorProto, helper, numpy_helper


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source")
    parser.add_argument("output")
    args = parser.parse_args()
    model = onnx.load(args.source)
    weights = {node.input[1] for node in model.graph.node if node.op_type == "Conv"}
    casts = []
    for initializer in model.graph.initializer:
        if initializer.name not in weights or initializer.data_type != TensorProto.FLOAT:
            continue
        original_name = initializer.name
        values = numpy_helper.to_array(initializer).astype(np.float16)
        initializer.CopyFrom(numpy_helper.from_array(values, original_name + "_fp16"))
        casts.append(helper.make_node("Cast", [initializer.name], [original_name], to=TensorProto.FLOAT))
    for node in reversed(casts):
        model.graph.node.insert(0, node)
    onnx.checker.check_model(model)
    onnx.save(model, args.output)


if __name__ == "__main__":
    main()
