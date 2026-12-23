interface link_if #(parameter int LANES = 1)(input logic clk);
  typedef logic [7:0] octet_t;
  octet_t [LANES-1:0] data;
  logic ready;
  logic unused;
  modport sink(input clk, data, output ready);
endinterface

module receiver(link_if.sink rx, output logic seen);
  assign rx.ready = rx.data[1][7];
  always_ff @(posedge rx.clk) seen <= rx.data[0][0];
endmodule

module stage(link_if.sink port_in, output logic seen);
  receiver leaf(.rx(port_in), .seen(seen));
endmodule

module top(input logic clock, input logic [15:0] data, output logic ready, seen);
  link_if #(.LANES(2)) bus(.clk(clock));
  assign bus.data = data;
  assign ready = bus.ready;
  stage mid(.port_in(bus), .seen(seen));
endmodule
